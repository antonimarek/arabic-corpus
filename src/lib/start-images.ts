/** Portrait iPhones: width and height in points, pixels per point. */
const IPHONES = [
  [320, 568, 2],
  [375, 667, 2],
  [414, 736, 3],
  [375, 812, 3],
  [414, 896, 2],
  [414, 896, 3],
  [390, 844, 3],
  [393, 852, 3],
  [402, 874, 3],
  [420, 912, 3],
  [428, 926, 3],
  [430, 932, 3],
  [440, 956, 3],
] as const;

/** --background in globals.css. */
const COLORS = { light: "#f5f2ec", dark: "#141311" } as const;

/**
 * What iOS shows while the home screen app starts, before the page is there.
 * It only uses an image with the exact size of the screen.
 */
export const START_IMAGES = IPHONES.flatMap(([w, h, ratio]) =>
  (["light", "dark"] as const).map((scheme) => ({
    name: `${w * ratio}x${h * ratio}-${scheme}`,
    width: w * ratio,
    height: h * ratio,
    color: COLORS[scheme],
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait) and (prefers-color-scheme: ${scheme})`,
  })),
);
