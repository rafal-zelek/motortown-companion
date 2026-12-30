import type { Meta, StoryObj } from "@storybook/vue3-vite";
import ModsHarness from "./ModsHarness.vue";

const meta = {
  component: ModsHarness,
  title: "Mods/Home",
  argTypes: { lang: { control: "inline-radio", options: ["en", "pl"] } },
} satisfies Meta<typeof ModsHarness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const UpdateAvailable: Story = { args: { scenario: "homeUpdate" } };
export const NothingInstalled: Story = { args: { scenario: "homeNew" } };
export const UnfinishedInstall: Story = { args: { scenario: "homeBroken" } };
export const GameUpdated: Story = { args: { scenario: "homeGameChanged" } };
export const GameUpdatedSeveral: Story = {
  args: { scenario: "homeGameChangedMany" },
};
export const Polish: Story = { args: { scenario: "homeUpdate", lang: "pl" } };
