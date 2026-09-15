import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { useRouter } from 'expo-router';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { useLayoutScale } from '@/src/utils/scale';

type Props = {
  title: string;
};

/**
 * The one header for every screen pushed over the tabs — settings, storage,
 * the scripture index, legal pages. A back chevron, a centred title, and an
 * empty slot of the same width on the right so the title is truly centred.
 */
export function ScreenHeader({ title }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const { headerIcon } = useLayoutScale();

  const goBack = () => {
    // A deep link can open one of these screens with nothing beneath it.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <View style={styles.bar}>
      <Pressable
        onPress={goBack}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={({ pressed }) => [styles.side, { opacity: pressed ? 0.5 : 1 }]}>
        <ChevronLeft size={headerIcon} color={colors.ink} strokeWidth={1.9} />
      </Pressable>
      <Text
        numberOfLines={1}
        accessibilityRole="header"
        style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
        {title}
      </Text>
      <View style={styles.side} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    // With the 44pt button's inset the chevron glyph lands on the 20pt gutter.
    paddingHorizontal: space[2],
  },
  side: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    lineHeight: 22,
  },
});
