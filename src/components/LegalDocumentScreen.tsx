import type { ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LEGAL_CONTACT_EMAIL, LEGAL_EFFECTIVE_DATE } from '@/src/legal/contact';
import type { LegalSection } from '@/src/legal/content';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space, type } from '@/src/theme/tokens';

type Props = {
  title: string;
  sections: LegalSection[];
  footer?: ReactNode;
};

export function LegalDocumentScreen({ title, sections, footer }: Props) {
  const { colors } = useTheme();
  const router = useRouter();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
          <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Back</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]} numberOfLines={1}>
          {title}
        </Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 13, marginBottom: space[4] }}>
          Effective {LEGAL_EFFECTIVE_DATE}
        </Text>
        {sections
          .filter((s) => s.heading !== 'Effective date')
          .map((section) => (
            <View key={section.heading} style={styles.section}>
              <Text style={[styles.heading, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
                {section.heading}
              </Text>
              <Text style={[styles.paragraph, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
                {section.body}
              </Text>
            </View>
          ))}
        {footer}
        <Pressable
          onPress={() => void Linking.openURL(`mailto:${LEGAL_CONTACT_EMAIL}`)}
          style={{ marginTop: space[4], marginBottom: space[8] }}>
          <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>{LEGAL_CONTACT_EMAIL}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingBottom: space[3],
  },
  title: { ...type.screenTitle, fontSize: 17, flex: 1, textAlign: 'center' },
  body: { paddingHorizontal: space[5], paddingBottom: space[6] },
  section: { marginBottom: space[5] },
  heading: { fontSize: 15, marginBottom: space[2] },
  paragraph: { fontSize: 15, lineHeight: 22 },
});
