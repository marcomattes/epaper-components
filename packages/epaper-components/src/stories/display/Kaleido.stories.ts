import type { Meta, StoryObj } from '@storybook/web-components';
import { html } from 'lit';

const meta: Meta = {
  title: 'Display/Kaleido',
  tags: ['autodocs'],
  parameters: {
    docs: {
      subtitle: 'Since v1.0.1',
      description: {
        component:
          'Palette of ink, paper and the five Kaleido accent colors (red, orange, yellow, green, blue), each next to a Bayer-dithered preview of how the panel renders it. The element always shows the whole palette; `cell` sets the dither grain.',
      },
    },
  },
  argTypes: {
    cell: {
      control: { type: 'number', min: 1, max: 88 },
      description: 'Dither cell size in px',
    },
  },
  render: (args) => html`<e-kaleido cell=${args.cell ?? 3}></e-kaleido>`,
};
export default meta;

type Story = StoryObj;

export const AllColors: Story = {
  args: { cell: 4 },
};

export const FineCells: Story = {
  args: { cell: 1 },
};

export const CoarseCells: Story = {
  args: { cell: 8 },
};
