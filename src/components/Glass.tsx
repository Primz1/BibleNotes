import {
  Platform,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';

import { useTheme } from '@/src/theme/ThemeProvider';
import type { ThemeColors } from '@/src/theme/tokens';

/**
 * Liquid Glass exists only on iOS 26+. expo-glass-effect ships no Android code
 * at all — its GlassView is a bare View there — and some iOS 26 betas lack the
 * API, so both checks run once, up front.
 */
const LIQUID_GLASS =
  Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** `neutral` is clear chrome; `ink` marks the selected or primary state. */
export type GlassTone = 'neutral' | 'ink';

type Props = ViewProps & {
  tone?: GlassTone;
  /**
   * Content scrolls behind this surface (the FAB over the notes list), so it
   * needs enough fill to keep its own icon legible. Chrome that sits on plain
   * page ground can stay almost clear.
   */
  overContent?: boolean;
  /** Glass responds to touch (iOS). Set on surfaces whose children are buttons. */
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Chrome surface for floating controls — the tab bar, the FAB, filter pills.
 *
 * Never animate this view or a parent to `opacity: 0`: UIKit drops the glass
 * effect entirely at zero opacity and it does not come back.
 */
export function Glass({
  tone = 'neutral',
  overContent = false,
  interactive = false,
  style,
  children,
  ...rest
}: Props) {
  const { colors, isDark } = useTheme();

  if (LIQUID_GLASS) {
    return (
      <GlassView
        {...rest}
        // Follow the in-app theme toggle, not the system appearance.
        colorScheme={isDark ? 'dark' : 'light'}
        tintColor={tone === 'ink' ? colors.ink : undefined}
        isInteractive={interactive}
        style={style}>
        {children}
      </GlassView>
    );
  }

  return (
    <View {...rest} style={[liquidRim(tone, colors, isDark, overContent), style]}>
      {children}
    </View>
  );
}

/*
 * Rim stacks ported from the LiquidButton in 21st.dev's "Liquid Glass Button"
 * (designali-in). On the web that component pairs these shadows with an SVG
 * displacement backdrop-filter; Android can do neither backdrop filters nor
 * SVG filters, but React Native's boxShadow does support the inset, negative
 * spread layers that carry most of the look:
 *
 *   - two hard, offset inset edges (top-left / bottom-right) — the refraction
 *     line where the lens meets the page
 *   - two soft 1px inset edges — the polished bevel
 *   - two wide inset glows — the thickness of the glass
 *   - a faint outer lift and halo
 *
 * Light theme draws the edges dark, the way glass on paper reads; dark theme
 * draws them light, the way glass catches light on a dark desk. Copied value
 * for value from the Tailwind arbitrary shadows.
 */
const RIM_LIGHT =
  '0 0 6px rgba(0,0,0,0.03), 0 2px 6px rgba(0,0,0,0.08), ' +
  'inset 3px 3px 0.5px -3px rgba(0,0,0,0.9), inset -3px -3px 0.5px -3px rgba(0,0,0,0.85), ' +
  'inset 1px 1px 1px -0.5px rgba(0,0,0,0.6), inset -1px -1px 1px -0.5px rgba(0,0,0,0.6), ' +
  'inset 0 0 6px 6px rgba(0,0,0,0.12), inset 0 0 2px 2px rgba(0,0,0,0.06), ' +
  '0 0 12px rgba(255,255,255,0.15)';

const RIM_DARK =
  '0 0 8px rgba(0,0,0,0.03), 0 2px 6px rgba(0,0,0,0.08), ' +
  'inset 3px 3px 0.5px -3.5px rgba(255,255,255,0.09), inset -3px -3px 0.5px -3.5px rgba(255,255,255,0.85), ' +
  'inset 1px 1px 1px -0.5px rgba(255,255,255,0.6), inset -1px -1px 1px -0.5px rgba(255,255,255,0.6), ' +
  'inset 0 0 6px 6px rgba(255,255,255,0.12), inset 0 0 2px 2px rgba(255,255,255,0.06), ' +
  '0 0 12px rgba(0,0,0,0.15)';

function liquidRim(
  tone: GlassTone,
  colors: ThemeColors,
  isDark: boolean,
  overContent: boolean
): ViewStyle {
  if (tone === 'ink') {
    // A solid selected state keeps its contrast; the light rim gives it the
    // same polished edge as the clear pills beside it.
    return { backgroundColor: colors.ink, boxShadow: isDark ? RIM_LIGHT : RIM_DARK };
  }
  return {
    // Near-clear on page ground, frosted where content passes underneath.
    backgroundColor: isDark
      ? `rgba(255,255,255,${overContent ? 0.08 : 0.03})`
      : `rgba(255,255,255,${overContent ? 0.7 : 0.35})`,
    boxShadow: isDark ? RIM_DARK : RIM_LIGHT,
  };
}
