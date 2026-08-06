import { StyleSheet, Text, View } from 'react-native';

import { LegalDocumentScreen } from '@/src/components/LegalDocumentScreen';
import { licenseNotices } from '@/src/legal/content';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';

export default function LicensesScreen() {
  const { colors } = useTheme();

  return (
    <LegalDocumentScreen
      title="Open Source"
      sections={[
        {
          heading: 'Third-party software',
          body: 'Church Notes uses open-source libraries. Key notices:',
        },
      ]}
      footer={
        <View style={{ gap: space[3], marginTop: space[2] }}>
          {licenseNotices.map((item) => (
            <View key={item.name}>
              <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 15 }}>
                {item.name}
              </Text>
              <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 14, marginTop: 2 }}>
                License: {item.license}
                {item.note ? ` — ${item.note}` : ''}
              </Text>
            </View>
          ))}
          <Text style={[styles.note, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
            Full license texts ship with each package in node_modules / your build cache. Bible and
            lexicon attributions are under Credits.
          </Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  note: { fontSize: 13, lineHeight: 18, marginTop: space[2] },
});
