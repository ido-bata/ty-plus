import { useEffect, useRef } from "react";
import { catalogThumb } from "../../styles/site";

export function EntryThumbnail({
	src,
	alt,
	onError,
	className = catalogThumb,
}: {
	src: string;
	alt: string;
	onError: () => void;
	className?: string;
}) {
	const imageRef = useRef<HTMLImageElement>(null);
	useEffect(() => {
		const image = imageRef.current;
		if (
			image?.getAttribute("src") === src &&
			image.complete &&
			image.naturalWidth === 0
		)
			onError();
	}, [src, onError]);

	return (
		<img
			ref={imageRef}
			className={className}
			src={src}
			alt={alt}
			onError={onError}
		/>
	);
}
