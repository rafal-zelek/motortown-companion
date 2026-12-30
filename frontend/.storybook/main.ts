import type { StorybookConfig } from "@storybook/vue3-vite";
export default {
  framework: "@storybook/vue3-vite",
  stories: ["../src/**/*.stories.ts"],
  staticDirs: [{ from: "../../internal/routing/maps", to: "/" }],
  async viteFinal(config) {
    config.server = { ...config.server, proxy: {} };
    return config;
  },
} satisfies StorybookConfig;
