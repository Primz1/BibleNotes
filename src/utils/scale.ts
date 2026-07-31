import { PixelRatio, useWindowDimensions } from 'react-native';

/** Scale a base size by the system font scale, with a soft cap so layout stays usable. */
export function scaled(size: number, maxFactor = 1.35): number {
  const factor = Math.min(PixelRatio.getFontScale(), maxFactor);
  return Math.round(size * factor);
}

/** Hook for layout that should adapt to screen width (phone vs tablet). */
export function useLayoutScale() {
  const { width, height, fontScale } = useWindowDimensions();
  const shortest = Math.min(width, height);
  const isCompact = shortest < 360;
  const isTablet = shortest >= 600;
  return {
    width,
    height,
    fontScale,
    isCompact,
    isTablet,
    /** Tab / chrome icon size following the OS font scale. */
    icon: scaled(isTablet ? 26 : 24),
    /** FAB diameter. */
    fab: scaled(isTablet ? 64 : 56),
    /** Header action icons (search, overflow). */
    headerIcon: scaled(isTablet ? 26 : 24),
    /** Horizontal page gutter. */
    gutter: isTablet ? 28 : isCompact ? 14 : 20,
  };
}
