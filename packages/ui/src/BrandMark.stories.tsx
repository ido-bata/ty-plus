import type { Meta, StoryObj } from "@storybook/react";
import { assertIconAspect } from "@/storybook/quality/fit";
import { BrandMark } from "./BrandMark";

const meta = {
	title: "Shared/Icons/BrandMark",
	component: BrandMark,
} satisfies Meta<typeof BrandMark>;

export default meta;

export const Default: StoryObj<typeof meta> = {
	play: async ({ canvasElement }) => {
		const svg = canvasElement.querySelector("svg");
		if (!svg) throw new Error("Missing brand mark");
		assertIconAspect(svg);
	},
};
