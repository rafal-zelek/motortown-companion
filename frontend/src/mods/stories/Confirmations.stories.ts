import type { Meta, StoryObj } from "@storybook/vue3-vite";
import ModsHarness from "./ModsHarness.vue";

const meta = {
  component: ModsHarness,
  title: "Mods/Notice and confirmations",
  argTypes: { lang: { control: "inline-radio", options: ["en", "pl"] } },
} satisfies Meta<typeof ModsHarness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const FirstInstallNotice: Story = { args: { scenario: "notice" } };
export const AboutModsAndAccount: Story = { args: { scenario: "noticeAbout" } };
export const RemoveMod: Story = { args: { scenario: "removeMod" } };
export const RemoveRepository: Story = {
  args: { scenario: "removeRepository" },
};
export const PolishRemoveRepository: Story = {
  args: { scenario: "removeRepository", lang: "pl" },
};
