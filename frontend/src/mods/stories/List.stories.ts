import type { Meta, StoryObj } from "@storybook/vue3-vite";
import ModsHarness from "./ModsHarness.vue";

const meta = {
  component: ModsHarness,
  title: "Mods/List",
  argTypes: { lang: { control: "inline-radio", options: ["en", "pl"] } },
} satisfies Meta<typeof ModsHarness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Loading: Story = { args: { scenario: "loading" } };
export const LongNames: Story = { args: { scenario: "stress" } };
export const LongNamesNarrow: Story = {
  args: { scenario: "stress", width: 340 },
};
export const SeveralRepositories: Story = { args: { scenario: "mixed" } };
export const FirstVisit: Story = { args: { scenario: "first" } };
export const Empty: Story = { args: { scenario: "empty" } };
export const Offline: Story = { args: { scenario: "offlineList" } };
export const RepositoryGone: Story = { args: { scenario: "goneRepo" } };
export const BlockedMod: Story = { args: { scenario: "blockedList" } };
export const UnfinishedInstall: Story = { args: { scenario: "brokenList" } };
export const RepositoryRemoved: Story = { args: { scenario: "orphans" } };
export const GameUpdated: Story = { args: { scenario: "gameChanged" } };
export const Wide: Story = {
  args: { scenario: "mixed", width: 920, height: 688 },
};
export const Narrow: Story = { args: { scenario: "mixed", width: 340 } };
export const Polish: Story = { args: { scenario: "mixed", lang: "pl" } };
