import type { Meta, StoryObj } from "@storybook/vue3-vite";
import ModsHarness from "./ModsHarness.vue";

const meta = {
  component: ModsHarness,
  title: "Mods/Add repository",
  argTypes: { lang: { control: "inline-radio", options: ["en", "pl"] } },
} satisfies Meta<typeof ModsHarness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const PasteALink: Story = { args: { scenario: "addOpen" } };
export const Loading: Story = { args: { scenario: "addLoading" } };
export const NotAGitHubLink: Story = { args: { scenario: "addInvalid" } };
export const NotFound: Story = { args: { scenario: "addMissing" } };
export const PrivateRepository: Story = { args: { scenario: "addPrivate" } };
export const NoCatalog: Story = { args: { scenario: "addNoCatalog" } };
export const ServerModsOnly: Story = { args: { scenario: "addServerOnly" } };
export const BrokenCatalog: Story = { args: { scenario: "addBadCatalog" } };
export const NewerCatalog: Story = { args: { scenario: "addNewerCatalog" } };
export const AlreadyAdded: Story = { args: { scenario: "addDuplicate" } };
export const Offline: Story = { args: { scenario: "addOffline" } };
export const PolishNotFound: Story = {
  args: { scenario: "addMissing", lang: "pl" },
};
