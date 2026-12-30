import type { Meta, StoryObj } from "@storybook/vue3-vite";
import ModsHarness from "./ModsHarness.vue";

const meta = {
  component: ModsHarness,
  title: "Mods/Mod page",
  argTypes: { lang: { control: "inline-radio", options: ["en", "pl"] } },
} satisfies Meta<typeof ModsHarness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NotInstalled: Story = { args: { scenario: "page" } };
export const WithUpdate: Story = { args: { scenario: "pageUpdate" } };
export const Flagged: Story = { args: { scenario: "pageFlagged" } };
export const Unscanned: Story = { args: { scenario: "pageUnscanned" } };
export const AcceptedResult: Story = { args: { scenario: "pageAccepted" } };
export const NotCheckedYet: Story = { args: { scenario: "pageNotChecked" } };
export const Offline: Story = { args: { scenario: "pageOffline" } };
export const OriginNotConfirmed: Story = { args: { scenario: "pageRejected" } };
export const UnknownGameVersion: Story = {
  args: { scenario: "pageUnknownBuild" },
};
export const EnlargedScreenshot: Story = { args: { scenario: "zoom" } };
export const Wide: Story = {
  args: { scenario: "page", width: 920, height: 688 },
};
export const Narrow: Story = { args: { scenario: "page", width: 340 } };
export const Polish: Story = { args: { scenario: "page", lang: "pl" } };
