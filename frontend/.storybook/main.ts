import type { StorybookConfig } from "@storybook/vue3-vite";
export default {
  framework: "@storybook/vue3-vite",
  stories: ["../src/**/*.stories.ts"],
  async viteFinal(config) {
    config.server = { ...config.server, proxy: {} };
    return config;
  },
} satisfies StorybookConfig;
