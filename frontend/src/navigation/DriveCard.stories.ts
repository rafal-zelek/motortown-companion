import type { Meta, StoryObj } from "@storybook/vue3-vite";
import DriveCard from "./DriveCard.vue";
const meta = {
  component: DriveCard,
  title: "Navigation/Drive card",
} satisfies Meta<typeof DriveCard>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Waiting: Story = { args: { destination: false } };
export const Driving: Story = {
  args: { destination: false, speed: 57, limit: 60 },
};
export const Turn: Story = {
  args: {
    destination: true,
    speed: 65,
    limit: 50,
    distance: 3400,
    minutes: 6,
    turn: "Turn right",
    turnDistance: 120,
  },
};
export const Arrived: Story = {
  args: { destination: true, speed: 0, distance: 10, minutes: 0 },
};
export const Night: Story = {
  ...Turn,
  args: { ...Turn.args, targetLabel: "Jeju Harbor Gas Station" },
  decorators: [
    () => ({
      template: '<div class="night" style="padding:16px"><story /></div>',
    }),
  ],
};
export const Unreachable: Story = {
  args: { destination: false, offline: true },
};
export const Ending: Story = {
  args: { destination: false, speed: 40, ending: true },
};
