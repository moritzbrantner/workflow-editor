// Shared Studio editor visual contract in the hosted workbench (#250). Deterministic layout and
// state checks on the realistic typed asset workflow; no screenshot is used as a pixel oracle.
//
// V1 The Studio stylesheet is the active theme and the shell carries Studio theme metadata.
// V2 The Appearance preference follows the system by default, switches the Studio light and dark
//    tokens and survives a reload.
// V3 At 1440 and 1920 the canvas dominates: compact one-row chrome, no routine selection count,
//    no page overflow, and the canvas keeps most of the viewport with the inspector open.
// V4 Single-line inspector properties share one label column and one aligned control edge.
// V5 Typed connection diagnostics stay readable: a blocked target carries an icon and its message,
//    highlights on a neutral surface with sufficient contrast, and stays non-actionable.
// V6 On a phone the document bar stays one row with several workflows open.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { expect, test, type Page } from "@playwright/test";

import { readWorkbenchUrl } from "../test-environment";

const workbench = readWorkbenchUrl(process.env);
const require = createRequire(import.meta.url);

/** A token value as the Studio stylesheet declares it for light mode. */
function studioLightToken(name: string) {
  const css = readFileSync(require.resolve("@moritzbrantner/ui/studio/styles.css"), "utf8");
  const root = css.slice(css.indexOf(":root {"), css.indexOf(".dark {"));
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(root);
  if (!match?.[1]) throw new Error(`Studio stylesheet does not declare ${name}`);
  return match[1].trim();
}

async function openAssetWorkflow(page: Page) {
  // Clear once, not per navigation, so a reload keeps the preferences under test.
  await page.goto(workbench);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  const defaultTitle = page.getByRole("button", { name: "Sales Data Pipeline", exact: true });
  await expect(defaultTitle).toBeVisible();
  await defaultTitle.click();
  await page.getByLabel("Workflow document", { exact: true }).selectOption("media-pipeline");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Product Image Generation", exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-slot="workflow-builder-node"]').first()).toBeVisible();
}

async function selectNode(page: Page, label: string) {
  await page
    .locator(`[data-slot="workflow-node-select"][aria-label="${label}"]`)
    .first()
    .evaluate((element) => (element as HTMLElement).click());
}

const rootToken = (page: Page, name: string) =>
  page.evaluate(
    (token) => getComputedStyle(document.documentElement).getPropertyValue(token).trim(),
    name,
  );

async function chooseAppearance(page: Page, scheme: "System" | "Light" | "Dark") {
  await page.getByRole("button", { name: /^Preferences/ }).click();
  const panel = page.getByRole("region", { name: "Workbench preferences" });
  await panel.getByRole("radio", { name: scheme, exact: true }).click();
  await expect(panel.getByRole("radio", { name: scheme, exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByRole("button", { name: "Close preferences" }).click();
}

test.describe("desktop", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop visual contract");

  test("V1 selects the Studio theme through the shared stylesheet and theme metadata", async ({
    page,
  }) => {
    await openAssetWorkflow(page);
    await expect(page.locator("main[data-ui-theme='studio']")).toHaveClass(/\bstudio\b/);
    expect(await rootToken(page, "--editor-canvas")).toBe(studioLightToken("--editor-canvas"));
    expect(await rootToken(page, "--primary")).toBe(studioLightToken("--primary"));
  });

  test("V2 switches Studio light and dark tokens and follows the system on request", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await openAssetWorkflow(page);
    const html = page.locator("html");
    // The default follows the system now that graph-editor nodes take the tokens (graph-editor#159).
    await expect(html).toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).not.toHaveClass(/\bdark\b/);
    const lightBackground = await rootToken(page, "--background");
    await page.emulateMedia({ colorScheme: "dark" });

    await chooseAppearance(page, "Dark");
    await expect(html).toHaveClass(/\bdark\b/);
    await expect(html).toHaveAttribute("data-color-scheme", "dark");
    expect(await rootToken(page, "--background")).not.toBe(lightBackground);

    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);

    await chooseAppearance(page, "System");
    await expect(html).toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).not.toHaveClass(/\bdark\b/);

    await chooseAppearance(page, "Light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).not.toHaveClass(/\bdark\b/);
  });

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`V3 keeps the canvas dominant with compact chrome at ${viewport.width}`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      await openAssetWorkflow(page);
      const area = viewport.width * viewport.height;
      const documentBar = page.locator(
        '[data-testid="workflow-editor"] > [data-slot="workbench-toolbar"]',
      );
      const commandBar = page.locator(
        '[data-slot="workbench-layout"] > [data-slot="workbench-toolbar"]',
      );
      const canvas = page.locator('[data-slot="workbench-canvas"]');

      // Routine counts stay out of the toolbar; commands stay operational.
      await expect(page.getByTestId("selection-count")).toHaveCount(0);
      await expect(commandBar.getByRole("button", { name: "Arrange all" })).toBeEnabled();
      await expect(commandBar.getByRole("button", { name: "Compile workflow" })).toBeEnabled();

      // Each chrome row is a single compact row.
      for (const bar of [documentBar, commandBar]) {
        const box = await bar.boundingBox();
        expect(box?.height ?? Infinity).toBeLessThanOrEqual(56);
      }
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= window.innerWidth + 1 &&
            document.documentElement.scrollHeight <= window.innerHeight + 1,
        ),
      ).toBe(true);

      await page.getByRole("button", { name: "Hide Node palette" }).click();
      // With nothing selected the inspector stays out of the way: the canvas is edge to edge.
      let box = await canvas.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(viewport.width * 0.9);
      expect(((box?.width ?? 0) * (box?.height ?? 0)) / area).toBeGreaterThan(0.8);

      // A selected node opens the inspector beside, not over, a still-dominant canvas.
      await selectNode(page, "Resize for web");
      const inspector = page.locator('[data-workflow-pane="inspector"]');
      await expect(inspector).toHaveAttribute("data-state", "open");
      box = await canvas.boundingBox();
      expect(((box?.width ?? 0) * (box?.height ?? 0)) / area).toBeGreaterThan(0.65);
      const inspectorBox = await inspector.boundingBox();
      expect((inspectorBox?.x ?? 0) + 1).toBeGreaterThanOrEqual((box?.x ?? 0) + (box?.width ?? 0));

      await page.getByRole("button", { name: "Show Node palette" }).click();
      const library = page.getByRole("region", { name: "Node palette", exact: true });
      const left = (await library.boundingBox())!;
      const center = (await canvas.boundingBox())!;
      expect(left.x + left.width).toBeLessThanOrEqual(center.x + 1);
      expect(center.x + center.width).toBeLessThanOrEqual(inspectorBox!.x + 1);
      expect(center.width).toBeGreaterThan(viewport.width / 2);
      await expect(inspector.getByRole("button", { name: "Node details" })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
      await page.getByRole("button", { name: "Fit view", exact: true }).click();
      await page.screenshot({ path: testInfo.outputPath("docked-workbench.png") });
    });
  }

  test("V4 aligns single-line inspector properties on one label column", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openAssetWorkflow(page);
    await selectNode(page, "Resize for web");
    const inspector = page.locator('[data-workflow-pane="inspector"]');
    await page.getByText("Node details", { exact: true }).click();
    await expect(inspector.getByLabel("Label", { exact: true })).toHaveValue("Resize for web");

    const rows = await inspector
      .locator('[data-slot="property-row"][data-field-layout="aligned"]')
      .evaluateAll((elements) =>
        elements
          .filter((element) => (element as HTMLElement).offsetParent !== null)
          .map((element) => {
            const label = element.querySelector("label, [data-slot='field-title']")!;
            const content = element.querySelector("[data-slot='field-content']")!;
            const labelBox = label.getBoundingClientRect();
            const contentBox = content.getBoundingClientRect();
            return {
              id: element.getAttribute("data-field-id"),
              labelLeft: Math.round(labelBox.left),
              labelRight: labelBox.right,
              controlLeft: Math.round(contentBox.left),
            };
          }),
      );
    // Label, kind, category and the exact X/Y position fields at least.
    expect(rows.map((row) => row.id)).toEqual(expect.arrayContaining(["label", "x", "y"]));
    expect(rows.length).toBeGreaterThanOrEqual(5);
    expect(new Set(rows.map((row) => row.labelLeft)).size).toBe(1);
    expect(new Set(rows.map((row) => row.controlLeft)).size).toBe(1);
    for (const row of rows) expect(row.labelRight).toBeLessThanOrEqual(row.controlLeft);

    // Multi-line editors keep a full-width control under their label.
    const description = inspector.locator('[data-field-id="description"]');
    await expect(description).toHaveAttribute("data-field-layout", "stacked");
  });

  for (const scheme of ["Light", "Dark"] as const) {
    test(`V5 keeps typed connection diagnostics readable and non-actionable (${scheme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openAssetWorkflow(page);
      await chooseAppearance(page, scheme);
      await page.getByRole("button", { name: "Hide Node palette" }).click();
      const before = await page.evaluate(() =>
        window.localStorage.getItem("moritzbrantner.workflow-editor.examples.v1"),
      );

      const port = page.getByRole("button", { name: "Start Style prompt Value", exact: true });
      await port.focus();
      await port.press("Shift+F10");
      const menu = page.getByRole("menu", { name: /Possible inputs/ });
      const blocked = menu.getByRole("menuitem", { name: "Resize for web Image", exact: true });
      await expect(blocked).toHaveAttribute("aria-disabled", "true");
      const diagnostic = blocked.locator('[data-slot="workflow-port-connection-diagnostic"]');
      await expect(diagnostic).toContainText("not assignable");
      await expect(diagnostic.locator("svg")).toBeVisible();

      await blocked.focus();
      await expect(blocked).toBeFocused();
      const contrast = await diagnostic.evaluate((element) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d", { willReadFrequently: true })!;
        const rgba = (color: string) => {
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
          return [r!, g!, b!, a! / 255] as const;
        };
        let background: readonly [number, number, number, number] = [0, 0, 0, 0];
        for (
          let node: Element | null = element;
          node && background[3] < 1;
          node = node.parentElement
        ) {
          const next = rgba(getComputedStyle(node).backgroundColor);
          if (next[3] === 0) continue;
          // Composite what is above so far onto this layer.
          const alpha = background[3] + next[3] * (1 - background[3]);
          background = [
            (background[0] * background[3] + next[0] * next[3] * (1 - background[3])) / alpha,
            (background[1] * background[3] + next[1] * next[3] * (1 - background[3])) / alpha,
            (background[2] * background[3] + next[2] * next[3] * (1 - background[3])) / alpha,
            alpha,
          ];
        }
        const luminance = ([r, g, b]: readonly number[]) => {
          const [lr, lg, lb] = [r!, g!, b!].map((channel) => {
            const value = channel / 255;
            return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
        };
        const text = luminance(rgba(getComputedStyle(element).color));
        const surface = luminance(background);
        return (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05);
      });
      expect(contrast).toBeGreaterThanOrEqual(4.5);

      // Activating a blocked target changes nothing.
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      expect(
        await page.evaluate(() =>
          window.localStorage.getItem("moritzbrantner.workflow-editor.examples.v1"),
        ),
      ).toBe(before);
    });
  }
});

test("V6 keeps the phone document bar to one row with several workflows open", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chrome", "Mobile visual contract");
  await openAssetWorkflow(page);
  const documentBar = page.locator(
    '[data-testid="workflow-editor"] > [data-slot="workbench-toolbar"]',
  );
  await expect(documentBar.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  await expect(documentBar.getByRole("button", { name: "Redo", exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="workflow-document-tabs"]')).toBeAttached();
  const box = await documentBar.boundingBox();
  expect(box?.height ?? Infinity).toBeLessThanOrEqual(56);
  // The document menu stays in view; only the open-workflow tabs scroll beside it.
  const trigger = await page.locator("[data-workflow-document-menu-trigger]").boundingBox();
  expect(trigger?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect(trigger?.width ?? 0).toBeGreaterThan(80);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
});
