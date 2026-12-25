# Node face and inspector responsibilities

Decision Atlas 5.6 (owner choice A): frequent settings are edited directly on the node, and
advanced or precision settings live in the inspector. Both entry points use the same document
mutations, validation and undo history. A field has one primary editor; the inspector does not
repeat a frequent node control without a reason.

| Field                                                       | On the node (frequent)                                                                  | In the inspector (advanced/precision)                       |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Label                                                       | Inline rename (double-click or node menu **Rename**)                                    | **Label** field, which is also keyboard-reachable           |
| JSON source value (`json.string`/`number`/`boolean`/`null`) | Value control in the body or the minimized header                                       | —                                                           |
| Dynamic ports (object/array/decomposition)                  | Port names, expression editor and add/remove actions on the node                        | —                                                           |
| Iteration bound, state type, stop                           | Summary in the package label                                                            | Bound, state type and result contract fields                |
| Position                                                    | Drag, or Shift+Arrow / Alt+Shift+Arrow                                                  | Exact **X** / **Y**                                         |
| Description, category, kind, status                         | — (not on the node face)                                                                | Description, category, read-only kind, status               |
| Nested workflow, body or composition                        | Node menu **Open workflow** / **Open body** / **Open composition**, Enter, double-click | Workflow document, recursion depth, interface and port sync |
| Delete                                                      | Node menu and the Delete shortcut                                                       | —                                                           |
| Persistence, other schema fields, port payloads             | —                                                                                       | Their inspector sections                                    |

### Put a setting on a port row

Bind a number, boolean or select field to one existing input or output in the template. For example, a group with a radius input can use this inspector field.

```ts
{ path: "radius", label: "Radius", kind: "number", min: 0.001, inlinePort: { direction: "input", id: "radius" } }
```

Use `integer: true` for counts. Each row accepts one field. The template registry checks port references and duplicates. Enter or blur commits a number, Escape cancels it, and checkboxes and choices commit immediately. These edits use the same schema and undo history as the inspector. A connected input shows the socket and keeps its default until disconnected. Use the inspector for precision edits and advanced fields.

The host decides which fields are primary: only fields with `inlinePort` appear on the node, and
the editor has no built-in list. Keep it to the one or two values people change while building a
graph; everything else goes in an inspector `section` such as "Advanced". Number fields can add:

- `unit`: shown beside the value on the node and in the inspector, for example `"pts"` or `"ms"`.
- `step`: the arrow-key increment. Alt+Arrow moves a tenth of it, Shift+Arrow ten times.
- `slider: true` (with `min` and `max`): the inspector adds a slider for coarse changes beside
  the exact value. Both edit the same value, and a typed value is never rounded to the step.

The field covers the row's port label and type, so its hint names them ("Score output
(number)"), and the socket keeps the type colour. A stored value the field refuses, such as an
imported 150 for a 0–100 threshold, stays as it is and is flagged on the node and in the
inspector until a valid edit replaces it. A press or drag on the control edits it and selects the
node; it never drags the node. Collapsing a node hides its fields and keeps their values.

```ts
{ path: "threshold", label: "Qualified at", kind: "number", min: 0, max: 100, unit: "pts",
  inlinePort: { direction: "output", id: "score" } },
{ path: "weights.engagement", label: "Engagement weight", kind: "number", min: 0, max: 1,
  step: 0.05, slider: true, section: "Advanced" },
```

![Score lead's threshold and Qualification rule's Strict on the nodes, Score lead's advanced settings in the inspector](review/259-primary-parameters/chromium-node-and-inspector.png)

### Collapsing and connecting nodes

Use the chevron beside the title to collapse or expand a node. A side with one socket keeps its direct connection target. A number on the edge shows how many sockets are available on that side. Hover, tap or press Enter on the number to open the list. Drag a wire over the number and release on a named socket, or choose the socket with the keyboard. Escape dismisses the list. Each connection still stores its individual port ID.

Shift-click another node title to extend a selection. Use Ctrl+G (Cmd+G on macOS) to group the selection. Add Shift to the grouping shortcut to ungroup.

### Groups, find and zoom levels

graph-editor's `GraphCanvas` draws every group (graph-editor#162). The workflow stores the collapse state in `group.minimized` and draws no frame of its own.

- **Collapse and expand** with the chevron on the frame or the card, Ctrl+↑ / Ctrl+↓ (Cmd on macOS) for the selected groups, or the group inspector. A collapsed group is one card at the frame's top-left corner. The card shows the title, the member count and one row per boundary port. Members and internal connections are not drawn. Each crossing connection keeps its identity and ends on its row. Each change is one undo step. Expanding removes the flag, so the saved document matches one that was never collapsed. Nodes, connections, ports, validation and the compiled workflow are the same either way.
- **Move** a group by dragging its frame or card. All members move by one offset, as one undo step.
- **Rename, Ungroup and Delete contents** are in the group menu, which `GraphCanvas` opens from the **…** trigger on the frame's title or the card's header, a right-click, a touch long-press, or ContextMenu / Shift+F10 on a focused frame or card (graph-editor#221). **Rename** turns the group's title into a field: Enter or leaving it saves, Escape keeps the old name. The workflow only supplies the items and the field (`useWorkflowWorkbenchGroupActions` in `src/react/workbench-group-actions.tsx`); each is one undo step. Adding an action is one more item there. Read-only workbenches and hosts that hide node controls get no menu.
- **Find** (Ctrl+F / Cmd+F on the focused canvas, or **Find node** on the canvas toolbar) searches the nodes already in the workflow by label, id, category and group. Choosing a node inside a collapsed group expands that group (one undo step), selects the node and brings it into view. **Trace upstream** and **Trace downstream** highlight the selected nodes' dependency paths. Neither edits the document. Hosts reach the same behaviour through `controller.graph.actions.findNode`, `traceSelection`, `revealNodes`, `collapseSelection`, `expandSelection` and `setGroupsCollapsed`.
- **Align and distribute** (graph-editor#217) are on `controller.graph.actions.alignSelection(mode)` and the eight `align-*` / `distribute-*` commands. They measure the workflow's node geometry and treat a selected group as one item. While two or more nodes or groups are selected, the workflow toolbar's Layout group (the Actions sheet on a phone) shows graph-editor's **Align and distribute** menu (`GraphWorkbenchAlignMenu`, graph-editor#222). Aligning needs two items and distributing three; each action is one undo step. Read-only workbenches show no menu.
- **Zoom levels** (`workflowEditorSemanticZoom` in `src/react/workbench-graph-view.ts`): from 65% a node shows everything, including its inline fields; from 60% it shows its header and typed ports (labels, type text and colours); below that, down to the 50% minimum, it shows only its label. Workflows are edited inline and the reference workflows open at 70%, so full detail reaches lower than graph-editor's 75% default. With the 0.03 hysteresis, the toolbar's 70%, 60% and 50% steps each show one level. Geometry never changes between levels. The toolbar's zoom buttons and **Fit view**, and the controller's `view.setZoom` and `actions.fitView`, all run the canvas's own zoom and fit (`viewportControlRef`, graph-editor#206). Fit view fits nodes, group frames or cards, and wire ties into the visible canvas.

Every one of these actions starts from the latest document and selection of its event. When the canvas reports a collapse, a selection and a viewport change together, as find does, all three land (graph-editor#208). Known limit: `WorkflowEditor` records a viewport change as an undo step (#305), so after find the first Undo restores the view and the second collapses the group again.

### Adding nodes at the cursor

The node search creates a palette template where you are working (#255). It opens from:

- a right-click or double-click on the empty canvas, at the pointer;
- Tab while the canvas itself has focus, at the pointer when it rests over the canvas, otherwise at
  the canvas centre. Shift+Tab and Tab from nodes, ports or fields keep ordinary focus traversal;
- the **Add node** toolbar command (also in the mobile Actions sheet), at the canvas centre;
- **Create connected node…** in a port's connection menu (right-click, the context-menu key or
  Shift+F10 on a port);
- **Insert node…** in a connection's menu, which inserts the chosen node into that connection (see
  below);
- a wire dragged from an output and released over the empty canvas (mouse, pen or touch), at the
  release point. The wire's preview clears and the search connects the chosen node to that output.
  A release on a node body, on a port that refuses the wire, or a dragged existing connection end
  keeps the ordinary canvas behaviour.

Type to filter with the palette's search text, move with the arrow keys and press Enter or click to
create. Escape, Tab or a press outside closes the search without changing the document. The new
node is centred on the graph point under the cursor at the current pan and zoom and is selected.

From a port, the list holds only templates with a port of the opposite direction. The template
registry's TypeScript lookup proposes compatible ports and `validateWorkflowEditorConnection`
confirms each one, so payload modes, cardinality and constructor ports follow the same rules as a
dragged wire. A template with several compatible ports is listed once per port. Templates whose
ports all refuse the connection are listed disabled with the reason. The node is placed beside the
port (or, from a released wire, with its input side where the wire ended) and connected in one
undoable edit; a refused template never adds a node.

The candidate list, filtering and the combined add-and-connect change live in
`src/react/node-search-model.ts`; every entry point goes through `useWorkflowNodeSearch` in
`src/react/node-search-menu.tsx`. A new entry point calls `openAt(clientX, clientY, { origin })`;
`origin.gap` sets the distance between that point and the new node's connecting side (the port
menu uses the default gap, a released wire `0`). The released wire comes from `GraphCanvas`
`onConnectionDrop` (graph-editor#193), which the workbench takes only for a new connection over
the empty canvas.

### Inserting a node into a connection and explicit conversions

Select a connection to see **Insert node** in the inspector. It lists every catalog template whose
ports fit both ends. A template appears once for each legal input and output pair, so a template
with two matching inputs appears twice. You always choose the pair; the editor never guesses.
Choosing one removes the connection and adds the node, centred between the ends. The source then
feeds the chosen input, and the chosen output feeds the original target. This is one undoable edit,
and the inserted node is selected. The removed connection's `data`, `metadata`, `type` and `color`
move to the downstream connection, which keeps the original target input.

If you drag a wire onto an input that refuses its type, payload mode or media type, the connection
is still refused. Nothing is coerced. When a catalog template can bridge the two ports, a
**Insert a conversion?** card appears at the bottom of the canvas. It shows the validator's reason
and the matching templates. Choose one to insert it and connect both sides in one undoable edit.
Escape or **Dismiss** leaves the document unchanged. When no template fits, the announcement says
so, for example "No registered conversion can connect number to string here." Cycles and occupied
inputs are never offered conversions. Every refusal without an offer also shows its reason at the
bottom of the canvas until Escape or the next press.

![Insert node for a selected connection](review/256-connection-bridges/chromium-insert-into-edge.png)

![A refused number-to-text connection offering Format number](review/256-connection-bridges/chromium-conversion-offer.png)

The same insertion works directly on the canvas:

- **Drag a node onto a connection.** Drag an existing node (mouse, pen or touch) or a palette
  template over a connection. The connection under the pointer previews the drop. When exactly one
  input and output pair fits, dashed wires lead to the node's ports and the hint names them
  ("Insert Tidy: Text → Text"). A refused node shows the validator's reason ("Can't insert
  Report: …"). Releasing a fitting node splits the connection in one undoable edit. A dragged node
  stays where it was released, and its move is committed with the split. A template is centred on
  the drop point. When several pairs fit, the hint says so, and the drop opens the pairs as a list
  at the drop point. Nothing is inserted until you choose. Escape, **Dismiss** or a press outside
  leaves the edge alone: a dragged node stays where you released it, and a template is not added.
  A refused drop is an ordinary move or palette drop.
- **The connection menu.** Right-click a connection, long-press it on touch, or press the
  context-menu key or Shift+F10 on a focused connection. **Insert node…** opens the node search
  at that point, listing every template once per legal port pair, with templates refused for their
  types disabled and explained. The chosen template is centred there and inserted in one undoable
  edit. **Delete connection** removes it.
- **The port menu.** A target refused for its type, payload mode or media type stays disabled with
  its diagnostic, and each registered conversion that bridges it is listed below it as
  **Convert with …**. Choosing one inserts the converter and connects both sides in one undoable
  edit. Occupied inputs and cycles are never offered conversions.

![Dragging Tidy onto a connection previews the insertion](review/256-connection-bridges/chromium-drop-node-preview.png)

![A template with two fitting inputs asks at the drop point](review/256-connection-bridges/chromium-drop-port-choice.png)

![Insert node… from the connection menu opens the node search for that connection](review/256-connection-bridges/chromium-edge-menu-search.png)

![The port menu offers Format number for a refused text input](review/256-connection-bridges/chromium-port-menu-conversion.png)

All entry points use one model. `findWorkflowEditorConnectionBridgePorts` lists the legal port
pairs for any node, new or existing. `findWorkflowEditorConnectionBridges` lists them for templates.
`bridgeWorkflowEditorConnection` commits one pair. Each leg is checked with
`validateWorkflowEditorConnection`, the validator that dragged connections use. The second leg is
checked after the first is applied, so propagated types count. The workbench's bridge service
(`context.connectionBridges`, in `src/react/connection-bridge-model.ts`) wraps it:

- `find(request)` lists the catalog templates for a connection, one choice per port pair.
- `match(request, subject)` lists the pairs of one template or existing node
  (`{ type: "template", templateId }` or `{ type: "node", nodeId }`), or the validator's refusal.
  The canvas drop verdict comes from it through `getWorkflowConnectionBridgeDropVerdict`.
- `apply(request, choice, placement)` commits one choice as one undoable edit.
  `placement.position` centres a new node, and `placement.nodePositions` commits moved nodes with
  the split.

To offer a new conversion, add a template whose ports declare it. For example, a `Format number`
template has a `number` input and a `string` output. No conversion is built in. Only valid
templates that the palette shows are considered. Custom inspectors can render
`WorkflowConnectionInsertionSection` with `context.connectionBridges`. A new entry point builds a
`WorkflowConnectionBridgeRequest` (`getWorkflowEdgeBridgeRequest(edge)` for an existing edge) and
calls the same service, so it gets the same choices and the same edit.

GraphCanvas owns the gestures: hit-testing a dragged node or payload against connections, the drop
preview, the connection menu with its long-press, and focus return (graph-editor#200). The
workbench only answers `getNodeDropOnEdge`, `onNodeDropOnEdge` and `getEdgeMenuItems`. Browsers
reveal a palette drag's payload only at the drop, so the workbench remembers the dragged template
from the drag start for the preview.

### Bundling connections with wire ties

A wire tie (#168) routes several connections through one movable point, so a dense graph reads
as cables instead of crossings. It is layout only: every connection keeps its id, its typed
source and target ports, its selection, rewiring and removal, and the compiled workflow is the
same with or without ties. graph-editor's `GraphCanvas` owns the gestures, routing and reveal
(graph-editor#83); Workflow Editor persists `document.wireTies` and turns each completed edit
into one `graph.wire-tie` operation, so it is one undo step.

- **Create:** the **Tie tool** toolbar toggle (also for touch), or Alt+drag, draws a stroke; the
  connections it crosses become one tie. **Tie connections**, shown in the toolbar while
  connections are selected, ties them (or adds them to the one tie already holding some).
- **Move:** drag the tie, or focus it and use the arrow keys (Alt for 1px). Arranging nodes or
  moving a whole bundle moves its tie with it.
- **Remove:** the tie's remove control, Delete on a focused tie, or **Untie connections** (shown
  while a selected connection is tied).
- **Inspect:** hovering, focusing or selecting a tied connection reveals its whole route with
  "From"/"To" labels. The edge inspector lists both typed endpoints (**From**/**To**, as
  `Node · Port: Type`) and its **Wire tie**.

Deleting a connection or node drops it from its tie, and an empty tie disappears; a stale member
in an imported file is a warning that normalization removes. Ties are saved, versioned, exported
and imported with the document. Iteration body views do not offer ties yet, because a body keeps
no document-level layout. Headless hosts use `changeWorkflowEditorWireTies`,
`createWorkflowEditorWireTieOperation` and `followWorkflowEditorWireTiesToNodes`; custom toolbars
read `controller.wireTies`.

### Canvas notes

A note (#306) is a plain-text box on the canvas for explanations, reminders and review comments.
Like a wire tie, it is presentation only: nodes, connections, typed ports, validation and the
compiled workflow are the same with or without notes. graph-editor's `GraphCanvas` draws notes
and owns their gestures (graph-editor#218); Workflow Editor persists `document.annotations` and
turns each completed edit into one `graph.annotation` operation, so it is one undo step.

- **Add:** **Add note** on the canvas toolbar (in its **More actions** menu when the toolbar is
  narrow), or Shift+N with focus in the workbench. The note is placed beside the selected node or
  group and attached to it, else in the middle of the view, and its text editor opens. Ctrl+Enter
  (Cmd+Enter) or leaving the editor saves; Escape discards.
- **Edit:** double-click the note, or focus it and press Enter or F2.
- **Move and resize:** drag the note or its corner, or focus it and use the arrow keys (Shift to
  resize). A note attached to a node moves with that node; a note on a group moves when the whole
  group moves. Arranging and aligning nodes take their notes along.
- **Attach and detach:** the note's controls list the nearest nodes and groups.
- **Find:** **Find node** (Ctrl+F / Cmd+F) also searches note text; choosing a note focuses it.
- **Remove:** the note's delete control, or Delete on a focused note.

Deleting a note's node or group keeps the note and its text and drops only the attachment. Notes
are saved, versioned, exported and imported with the document; a malformed note, a repeated id or
a missing target in an imported file is a warning that normalization repairs, never an error.
Version comparison lists note changes as presentation, not as added, removed or changed workflow
content. Read-only workbenches show notes without editing them. Iteration body views do not offer
notes yet, because a body keeps no document-level presentation. Headless hosts use
`changeWorkflowEditorAnnotations`, `createWorkflowEditorAnnotationOperation`,
`withWorkflowEditorPresentation` and `followWorkflowEditorAttachmentsToNodes`; custom hosts read
`controller.annotations` and the `add-note` command.

### Visible node information

The node face shows only what changes the next action: the label, an authored eyebrow or package
label, runtime status from an execution overlay (idle nodes draw no status dot), ports and the
node's own editors. Description, category and kind are shown in the inspector instead.
`toUiWorkflowBuilderNodes` leaves the description off the canvas node, and
`fromUiWorkflowBuilderNodes` restores it from the document node. The workbench hides the
category/kind chip with graph-editor's `showNodeCategory={false}`; kind and category stay on the
canvas node because node geometry depends on them.

## Navigating nested and composed workflows

A node can lead to one nested level (#257):

| Node               | Opens                                      | Edits there                                                                                     |
| ------------------ | ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Workflow reference | the referenced library document            | change that document, so every node that references it (#97)                                    |
| Iteration node     | its body, embedded in the document (#94)   | change only this node's body                                                                    |
| Composed node      | its composition, embedded in the document  | none: read-only. Its boundaries define the node's ports; use **Restore composition** to edit it |
| Linked instance    | its shared template revision's composition | none: the catalog owns it; **Detach to local copy** (#65) makes it editable as a composed node  |

Open the level from the node menu (**Open workflow**, **Open body**, **Open composition**), the
inspector's matching button, Enter on the canvas or on the selected node's title, or a
double-click on the node (on touch, the inspector button). A level that cannot open stays listed, disabled
with its reason: a missing referenced document (the inspector also offers **Create nested
workflow** to replace it) or the editor's nesting depth limit.

While a nested level is open, the document bar shows **↑** and a breadcrumb per level. **↑** or
Alt+↑ returns to the parent; any ancestor crumb returns directly to that level. Returning restores
the level's selection, including the instance it was left through, so the same node is selected
again. A document keeps its stored viewport; an embedded or read-only level returns to the view it
last showed this session. The current crumb states the level's ownership ("Shared by 2 nodes",
"Embedded", "Read-only"), and when names repeat, crumbs add the node they were opened from
("Enrich (via Lookup address)"), then the level. Navigation is view state: it never changes a
document, its history, dirty state or compiler output. Unsaved edits stay in the library and its
autosave as before, and a reload opens the active document according to the library's
`activeDocumentId` and open tabs.

![A two-level trail, opened from the second of two references to Enrich](review/257-nested-navigation/chromium-two-levels.png)

![A read-only composition with its trail](review/257-nested-navigation/chromium-composition.png)

All entry points share one model:

- `getWorkflowEditorNestedTarget(node)` names the level a node opens;
  `resolveWorkflowEditorEmbeddedView(document, nodeIds, { nodeTemplates })` projects an embedded
  body or composition to a document and says whether it is editable.
- `describeWorkflowEditorDocumentPath(library, path)` builds the crumbs (labels, opening instance,
  ownership, missing levels). `WorkflowEditorDocumentBreadcrumbs` renders them; custom chrome reads
  `controller.documentPathCrumbs`.
- The workbench's one open action per node (`src/react/nested-navigation.ts`) drives the node menu,
  the inspector, Enter and double-click. The editor's `useWorkflowEditorDocumentNavigation`
  (`src/editor/document-navigation.ts`) is the only way levels change and remembers each level's
  selection and viewport. Hosts open a level with `actions.openNestedLevel(node)`.

To add another nested kind, return it from `getWorkflowEditorNestedTarget`, project it in
`resolveWorkflowEditorEmbeddedView` (or give it its own path item), and describe its ownership in
`describeWorkflowEditorDocumentPath`; the menu, keyboard, trail and restoration then follow.

## Canvas gestures

graph-editor's `GraphCanvas` owns generic gestures. That covers background pan (pointer capture,
so a drag keeps panning outside the canvas, and one-finger touch pan), wheel pan and zoom, node
and group drag, drag ownership inside nodes, marquee selection, clearing the selection on an empty
click, connecting, rewiring, keyboard navigation and connection-target validation. Its status
region for refused connections is turned off (`showConnectionRejectionStatus={false}`); `onConnectionReject` sends the workflow's own reason to
the workbench announcer instead. Workflow Editor supplies only workflow semantics. These are
`isConnectionValid` (memoized: it runs once per candidate port), port-snap positions, group drag
sets and the node and port content.

Controls on a node face (JSON values, the object expression, port names, add/remove actions) do not
stop events. A press on them selects the node through `GraphCanvas`. Being form controls in a
consumer slot, they never start a node drag (graph-editor#46). Port-name editors cover the label and
type of their compact port row (graph-editor#47); the socket at the outer edge stays a drop target.

The workbench has no gesture handlers of its own (#254). It only chooses which inputs start the
generic gestures and passes that to `GraphCanvas` as `surfaceGestures` (graph-editor#191).
`workflowEditorCanvasSurfaceGestures` (`src/react/canvas-surface-gestures.ts`) is the default:

| Input on the empty canvas         | Workflow Editor                       | Graph Editor workbench  |
| --------------------------------- | ------------------------------------- | ----------------------- |
| Wheel                             | pans horizontally                     | scrolls natively        |
| Shift+wheel                       | pans vertically                       | scrolls natively        |
| Ctrl+wheel (and trackpad pinch)   | zooms continuously around the pointer | zooms in 10% steps      |
| Cmd+wheel                         | pans like the plain wheel             | zooms in 10% steps      |
| Drag                              | pans                                  | pans                    |
| Shift, Ctrl or Cmd+drag           | draws a marquee                       | draws a marquee         |
| Alt+drag (where ties are offered) | draws a wire-tie stroke               | draws a wire-tie stroke |
| One-finger touch drag             | pans (not remappable)                 | pans (not remappable)   |

The wheel rows are an intentional input-profile difference from the Graph Editor workbench; the
drag rows are graph-editor's built-in mapping. A wheel over a popover inside the canvas scrolls the
popover. A read-only canvas starts no drag gesture; the wheel still moves the view there, and the
document's stored viewport stays as it is.

A host with an input profile passes its own `surfaceGestures` to `WorkflowWorkbench`; a field it
leaves out keeps the workflow default. To derive the rules from shared input bindings, map the
host's action ids to gesture actions with graph-editor's adapter:

```ts
import { getGraphCanvasSurfaceGesturesFromBindings } from "@moritzbrantner/graph-editor/react";

const surfaceGestures = getGraphCanvasSurfaceGesturesFromBindings(resolvedBindings, {
  "canvas.zoom": "zoom",
  "canvas.pan-horizontal": "pan-x",
  "canvas.pan-vertical": "pan-y",
  "canvas.marquee": "marquee",
  "canvas.pan": "pan",
});
```

The adapter turns each single-stroke `WheelStroke` or primary `MouseButtonStroke` binding into a
rule for its exact modifiers, so an unbound modifier combination does nothing; check conflicts
with input-bindings first. Touch and keyboard input are not remapped.

Deleting is a workflow command, not a gesture (#302). The workbench's delete command owns Delete
and Backspace on the canvas: the canvas wrapper claims them before `GraphCanvas`, as graph-editor's
`GraphWorkbench` does over its own canvas. They remove the selection once and record one undo step,
the same as the toolbar and mobile **Delete**. `GraphCanvas` can still report one action as several
changes, as its own toolbar's **Delete selected** does with `onNodesChange` and then
`onEdgesChange`. The workbench runtime builds each change on the document and history already
changed in that event (`getLatestDocument`, and `commitDocument` with an updater function), so a
later change never writes back what an earlier one removed. A handler for such a change derives it
from the latest document, not from the rendered one.

Group frames, collapse cards, group drag and member hiding are `GraphCanvas`'s (#298). Workflow Editor
adds only the group menu described in [Groups, find and zoom levels](#groups-find-and-zoom-levels).
