import type { ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/src/components/ScreenHeader';
import { LEGAL_CONTACT_EMAIL, LEGAL_EFFECTIVE_DATE } from '@/src/legal/contact';
import type { LegalSection } from '@/src/legal/content';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';

type Props = {
  title: string;
  sections: LegalSection[];
  footer?: ReactNode;
};

export function LegalDocumentScreen({ title, sections, footer }: Props) {
  const { colors } = useTheme();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
      <ScreenHeader title={title} />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={[styles.effective, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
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
          accessibilityRole="link"
          style={styles.contact}>
          {/* Ink with an underline: accent is reserved for Scripture. */}
          <Text style={[styles.contactText, { color: colors.ink, fontFamily: fonts.uiMedium }]}>
            {LEGAL_CONTACT_EMAIL}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[1] },
  body: { paddingHorizontal: space[5], paddingTop: space[2], paddingBottom: space[6] },
  effective: { fontSize: 13, lineHeight: 18, marginBottom: space[5] },
  section: { marginBottom: space[5] },
  heading: { fontSize: 16, lineHeight: 22, marginBottom: space[2] },
  paragraph: { fontSize: 15, lineHeight: 23 },
  contact: { marginTop: space[2], marginBottom: space[8] },
  contactText: { fontSize: 15, textDecorationLine: 'underline' },
});
