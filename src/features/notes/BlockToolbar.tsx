import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CheckSquare, Link2, List } from 'lucide-react-native';

import type { Block } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { canInsertBlockType } from './blockInsertGuard';

export type BlockInsertType =
  | 'heading'
  | 'bullet'
  | 'checklist'
  | 'quote'
  | 'scripture'
  | 'noteLink';

type Props = {
  onInsert: (type: BlockInsertType) => void;
  /** Current note blocks — used to dim buttons that would spam empty rows. */
  blocks?: Block[];
};

export function BlockToolbar({ onInsert, blocks }: Props) {
  const { colors } = useTheme();
  const iconColor = colors.inkMuted;

  const items: { key: BlockInsertType; node: ReactNode }[] = [
    {
      key: 'heading',
      node: (
        <Text style={{ color: iconColor, fontFamily: fonts.uiSemiBold, fontSize: 16 }}>H</Text>
      ),
    },
    { key: 'bullet', node: <List size={18} color={iconColor} strokeWidth={1.75} /> },
    { key: 'checklist', node: <CheckSquare size={18} color={iconColor} strokeWidth={1.75} /> },
    {
      key: 'quote',
      node: (
        <Text style={{ color: iconColor, fontFamily: fonts.reading, fontSize: 20 }}>&ldquo;</Text>
      ),
    },
    {
      key: 'scripture',
      node: (
        <Text style={{ color: colors.accent, fontFamily: fonts.uiSemiBold, fontSize: 16 }}>✝</Text>
      ),
    },
    { key: 'noteLink', node: <Link2 size={18} color={iconColor} strokeWidth={1.75} /> },
  ];

  return (
    <View style={[styles.bar, { borderTopColor: colors.line, backgroundColor: colors.surface }]}>
      {items.map((item) => {
        const enabled = !blocks || canInsertBlockType(blocks, item.key);
        return (
          <Pressable
            key={item.key}
            onPress={() => {
              if (!enabled) return;
              onInsert(item.key);
            }}
            disabled={!enabled}
            hitSlop={8}
            style={[styles.btn, !enabled && styles.btnDisabled]}
            accessibilityLabel={`Insert ${item.key}`}
            accessibilityState={{ disabled: !enabled }}>
            {item.node}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: space[5],
    paddingVertical: space[3],
    paddingHorizontal: space[5],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  btn: {
    minWidth: 28,
    minHeight: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDisabled: {
    opacity: 0.28,
  },
});
