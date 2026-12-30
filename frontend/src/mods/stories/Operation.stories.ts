import type { Meta, StoryObj } from "@storybook/vue3-vite";
import ModsHarness from "./ModsHarness.vue";

const meta = {
  component: ModsHarness,
  title: "Mods/Install window",
  argTypes: { lang: { control: "inline-radio", options: ["en", "pl"] } },
} satisfies Meta<typeof ModsHarness>;
export default meta;
type Story = StoryObj<typeof meta>;
export const EverythingOk: Story = { args: { scenario: "installOk" } };
export const GameRunning: Story = { args: { scenario: "gameRunning" } };
export const UnknownGameVersion: Story = { args: { scenario: "unknownBuild" } };
export const AnotherModLoader: Story = { args: { scenario: "foreignLoader" } };
export const Offline: Story = { args: { scenario: "offline" } };
export const DownloadFailed: Story = { args: { scenario: "downloadFailed" } };
export const VirusTotalDetections: Story = { args: { scenario: "flagged" } };
export const NoScan: Story = { args: { scenario: "unscanned" } };
export const AttestationMissing: Story = {
  args: { scenario: "attestationMissing" },
};
export const AttestationInvalid: Story = {
  args: { scenario: "attestationInvalid" },
};
export const CatalogMismatch: Story = { args: { scenario: "catalogMismatch" } };
export const ReleaseReplaced: Story = { args: { scenario: "releaseReplaced" } };
export const SeeWhy: Story = { args: { scenario: "seeWhy" } };
export const Update: Story = { args: { scenario: "update" } };
export const UpdateBlocked: Story = { args: { scenario: "updateBlocked" } };
export const Interrupted: Story = { args: { scenario: "interrupted" } };
export const Repair: Story = { args: { scenario: "repair" } };
export const RepairChangedFiles: Story = {
  args: { scenario: "repairChangedFiles" },
};
export const PolishDetections: Story = {
  args: { scenario: "flagged", lang: "pl" },
};
export const ManyDetections: Story = { args: { scenario: "flaggedMany" } };
export const Narrow: Story = { args: { scenario: "flagged", width: 340 } };
