import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space, type } from '@/src/theme/tokens';

type Props = {
  title: string;
  body?: string;
};

export function EmptyState({ title, body }: Props) {
  const { colors } = useTheme();

  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
        {title}
      </Text>
      {body ? (
        <Text style={[styles.body, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
          {body}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: space[5],
    paddingTop: 64,
    alignItems: 'center',
  },
  title: {
    ...type.uiBody,
    textAlign: 'center',
  },
  body: {
    ...type.label,
    marginTop: space[2],
    textAlign: 'center',
  },
});
