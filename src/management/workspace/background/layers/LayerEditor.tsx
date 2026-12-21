import { Button, cx } from "@ty-plus/ui";
import { Grid2X2, Image, Palette } from "lucide-react";
import type { JSX } from "react";
import type { Layer } from "@/management/workspace/background/contract";
import { ImageLayerEditor } from "@/management/workspace/background/layers/ImageLayerEditor";
import { clampNumber } from "@/management/workspace/background/layers/layer-factory";
import { PatternLayerEditor } from "@/management/workspace/background/layers/PatternLayerEditor";
import {
	DEFAULT_LAYER_COLOR,
	LAYER_PRESET_COLORS,
} from "@/management/workspace/literals/layer-colors";
import { css } from "@/styled-system/css";
import { ColorField, NumberField } from "../components/Fields";

const layerIconClass = css({
	height: "4",
	width: "4",
	flexShrink: 0,
});

const editorRoot = css({
	display: "grid",
	width: "full",
	gap: "3",
});

// Issue #768: a disabled layer used to render its editor at full
// brightness — indistinguishable from an enabled layer. Dim the whole
// column like the shared controls' disabled treatment (opacity 0.5);
// the fields stay editable so the layer can be configured before it is
// re-enabled via the list checkbox.
const editorDimmed = css({ opacity: "0.5" });

const colorEditor = css({
	display: "grid",
	gap: "2",
});

const presetGrid = css({
	display: "grid",
	// Issue #778: `1fr` tracks let each square swatch grow with the editor
	// column — on wide dialogs the two preset rows ballooned (~250px) and
	// squeezed the preview band. Cap the track at a space token so
	// swatches stay a sane picker size; narrower columns still shrink
	// evenly via the `0` minimum.
	gridTemplateColumns: "repeat(5, minmax(0, var(--ty-space-12)))",
	// Issue #795: the capped 3rem tracks left ~80px of dead strip on the
	// right of wide editors while the hex field below ran full width.
	// `space-between` distributes that slack as gap so the last swatch
	// lands flush with the field's right edge; narrow columns still
	// shrink the tracks via the `0` minimum.
	justifyContent: "space-between",
	gap: "1",
});

const presetSwatch = css({
	// `uiSize="content"` on the Button leaves sizing to this class; the
	// explicit height/minHeight keep aspectRatio authoritative even if the
	// size class ordering ever changes.
	aspectRatio: "1 / 1",
	height: "auto",
	minHeight: "0",
	paddingInline: "0",
	// Issue #795: every preset is a near-black swatch — the old
	// `--color-ty-widget-border` (#0e0e0e) outline was invisible against
	// both the panel and the swatches themselves. `border.control` is the
	// identifiable-control tier the shared `ColorSwatch` already uses.
	borderColor: "border.control",
	_hover: { borderColor: "interactive.focus" },
});

const colorRing = css({
	// Issue #754: ink-12 (white @ 12%) was effectively invisible on the
	// darkest preset swatch (#1e1e1e) — the selected state read as
	// unselected. ink-40 keeps the ring quiet but perceptible on every
	// preset, including the near-black ones.
	boxShadow: "0 0 0 1px var(--color-ty-ink-40)",
});

export function LayerIcon({ layer }: { layer: Layer }): JSX.Element {
	if (layer.type === "image") {
		return <Image className={layerIconClass} />;
	}
	if (layer.type === "pattern") {
		return <Grid2X2 className={layerIconClass} />;
	}
	return <Palette className={layerIconClass} />;
}

export function LayerEditor(props: {
	layer: Layer;
	updateLayer: (id: string, updates: Partial<Layer>) => void;
	t: (key: string) => string;
}): JSX.Element {
	const { layer, updateLayer, t } = props;
	const updateNumber = (key: keyof Layer, min: number, max: number) => {
		return (value: number) => {
			updateLayer(layer.id, {
				[key]: clampNumber(value, min, max),
			});
		};
	};

	return (
		<div
			className={cx(editorRoot, layer.enabled ? "" : editorDimmed)}
			data-layer-editor=""
			data-layer-enabled={layer.enabled ? "true" : "false"}
		>
			<NumberField
				label={t("workspaceShell.backgroundPanel.opacity")}
				value={layer.opacity}
				min={0}
				max={100}
				onValueChange={updateNumber("opacity", 0, 100)}
			/>

			{layer.type === "color" ? (
				<div className={colorEditor}>
					<ColorField
						label={t("workspaceShell.backgroundPanel.color")}
						value={layer.color ?? DEFAULT_LAYER_COLOR}
						onColorChange={(value) => updateLayer(layer.id, { color: value })}
					/>
					<div className={presetGrid}>
						{LAYER_PRESET_COLORS.map((color) => (
							<Button
								key={color}
								type="button"
								variant="default"
								uiSize="content"
								fullWidth
								className={cx(
									presetSwatch,
									layer.color === color ? colorRing : "",
								)}
								style={{ backgroundColor: color }}
								title={color}
								onClick={() => updateLayer(layer.id, { color })}
							/>
						))}
					</div>
				</div>
			) : null}

			{layer.type === "image" ? (
				<ImageLayerEditor layer={layer} updateLayer={updateLayer} t={t} />
			) : null}

			{layer.type === "pattern" ? (
				<PatternLayerEditor layer={layer} updateLayer={updateLayer} t={t} />
			) : null}
		</div>
	);
}
