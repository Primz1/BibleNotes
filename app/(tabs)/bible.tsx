import { SafeAreaView } from 'react-native-safe-area-context';

import { BibleReader } from '@/src/features/bible/BibleReader';
import { useTheme } from '@/src/theme/ThemeProvider';
import { space } from '@/src/theme/tokens';

export default function BibleTabScreen() {
  const { colors } = useTheme();

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.bg, paddingTop: space[3] }}
      edges={['top']}>
      <BibleReader />
    </SafeAreaView>
  );
}
