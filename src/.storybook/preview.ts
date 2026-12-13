import type { Preview } from "@storybook/react-vite";

import "./preview.css";

const preview: Preview = {
  parameters: {
    layout: "fullscreen",
  },
  // Stories render with the shared Studio theme (#250); its light and dark tokens are switchable.
  globalTypes: {
    colorScheme: {
      description: "Studio theme color scheme",
      toolbar: {
        title: "Color scheme",
        icon: "mirror",
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    colorScheme: "light",
  },
  decorators: [
    (Story, context) => {
      const dark = context.globals.colorScheme === "dark";
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
      return Story();
    },
  ],
};

export default preview;
