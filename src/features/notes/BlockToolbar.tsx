import { useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  CheckSquare,
  ChevronLeft,
  Link2,
  List,
  Redo2,
  Undo2,
} from 'lucide-react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { Block, BulletListStyle } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { BULLET_LIST_STYLES } from './bulletListStyle';

export type BlockInsertType =
  | 'heading'
  | 'bullet'
  | 'checklist'
  | 'quote'
  | 'scripture'
  | 'noteLink';

export type FormatOptions = {
  listStyle?: BulletListStyle;
};

type Props = {
  onInsert: (type: BlockInsertType, opts?: FormatOptions) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  /** Kept for callers; formatting no longer dims buttons. */
  blocks?: Block[];
};

const SLIDE_MS = 240;
const SLIDE_PX = 28;
const slideEasing = Easing.out(Easing.cubic);

export function BlockToolbar({
  onInsert,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
}: Props) {
  const { colors } = useTheme();
  const iconColor = colors.inkMuted;
  const [listMode, setListMode] = useState(false);
  const bulletLongPressRef = useRef(false);
  const progress = useSharedValue(0);

  const openListStyles = () => {
    setListMode(true);
    progress.value = withTiming(1, { duration: SLIDE_MS, easing: slideEasing });
  };

  const closeListStyles = () => {
    progress.value = withTiming(0, { duration: SLIDE_MS, easing: slideEasing });
    setListMode(false);
  };

  const pickListStyle = (style: BulletListStyle) => {
    onInsert('bullet', { listStyle: style });
    progress.value = withTiming(0, { duration: SLIDE_MS, easing: slideEasing });
    setListMode(false);
  };

  const mainRowStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [1, 0], Extrapolation.CLAMP),
    transform: [
      {
        translateX: interpolate(progress.value, [0, 1], [0, -SLIDE_PX], Extrapolation.CLAMP),
      },
    ],
  }));

  const listRowStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        translateX: interpolate(progress.value, [0, 1], [SLIDE_PX, 0], Extrapolation.CLAMP),
      },
    ],
  }));

  const formatItems: { key: BlockInsertType; node: ReactNode; label: string }[] = [
    {
      key: 'heading',
      label: 'Heading',
      node: (
        <Text style={{ color: iconColor, fontFamily: fonts.uiSemiBold, fontSize: 16 }}>H</Text>
      ),
    },
    { key: 'bullet', label: 'Bullet list', node: <List size={18} color={iconColor} strokeWidth={1.75} /> },
    {
      key: 'checklist',
      label: 'Checklist',
      node: <CheckSquare size={18} color={iconColor} strokeWidth={1.75} />,
    },
    {
      key: 'quote',
      label: 'Quote',
      node: (
        <Text style={{ color: iconColor, fontFamily: fonts.reading, fontSize: 20 }}>&ldquo;</Text>
      ),
    },
    {
      key: 'noteLink',
      label: 'Note link',
      node: <Link2 size={18} color={iconColor} strokeWidth={1.75} />,
    },
  ];

  return (
    <View
      style={[styles.bar, { borderTopColor: colors.line, backgroundColor: colors.surface }]}
      accessibilityActions={[{ name: 'escape', label: 'Back to format tools' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'escape' && listMode) closeListStyles();
      }}>
      <View style={styles.viewport}>
        <Animated.View
          style={[styles.row, styles.rowLayer, mainRowStyle]}
          pointerEvents={listMode ? 'none' : 'box-none'}>
          {formatItems.map((item) => {
            if (item.key === 'bullet') {
              return (
                <Pressable
                  key={item.key}
                  onPress={() => {
                    if (bulletLongPressRef.current) {
                      bulletLongPressRef.current = false;
                      return;
                    }
                    onInsert('bullet', { listStyle: 'disc' });
                  }}
                  onLongPress={() => {
                    bulletLongPressRef.current = true;
                    openListStyles();
                  }}
                  delayLongPress={280}
                  hitSlop={8}
                  style={styles.btn}
                  accessibilityLabel="Format as bullet list. Long-press for list styles.">
                  {item.node}
                </Pressable>
              );
            }
            return (
              <Pressable
                key={item.key}
                onPress={() => onInsert(item.key)}
                hitSlop={8}
                style={styles.btn}
                accessibilityLabel={`Format as ${item.label}`}>
                {item.node}
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => onUndo?.()}
            disabled={!canUndo || !onUndo}
            hitSlop={8}
            style={styles.btn}
            accessibilityLabel="Undo"
            accessibilityState={{ disabled: !canUndo || !onUndo }}>
            <Undo2
              size={18}
              color={canUndo && onUndo ? iconColor : colors.inkFaint}
              strokeWidth={1.75}
            />
          </Pressable>
          <Pressable
            onPress={() => onRedo?.()}
            disabled={!canRedo || !onRedo}
            hitSlop={8}
            style={styles.btn}
            accessibilityLabel="Redo"
            accessibilityState={{ disabled: !canRedo || !onRedo }}>
            <Redo2
              size={18}
              color={canRedo && onRedo ? iconColor : colors.inkFaint}
              strokeWidth={1.75}
            />
          </Pressable>
        </Animated.View>

        <Animated.View
          style={[styles.row, styles.rowLayer, styles.listLayer, listRowStyle]}
          pointerEvents={listMode ? 'box-none' : 'none'}>
          <Pressable
            onPress={closeListStyles}
            hitSlop={8}
            style={styles.btn}
            accessibilityLabel="Back to format tools">
            <ChevronLeft size={20} color={iconColor} strokeWidth={1.75} />
          </Pressable>
          {BULLET_LIST_STYLES.map((style) => (
            <Pressable
              key={style.id}
              onPress={() => pickListStyle(style.id)}
              hitSlop={8}
              style={styles.btn}
              accessibilityLabel={style.label}>
              <Text
                style={{
                  color: colors.ink,
                  fontFamily: fonts.uiSemiBold,
                  fontSize: style.id === 'disc' ? 18 : 15,
                  minWidth: 22,
                  textAlign: 'center',
                }}>
                {style.preview}
              </Text>
            </Pressable>
          ))}
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingVertical: space[3],
    paddingHorizontal: space[4],
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  viewport: {
    height: 28,
    overflow: 'hidden',
    position: 'relative',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
    height: 28,
    width: '100%',
  },
  rowLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[4],
  },
  listLayer: {
    zIndex: 2,
  },
  btn: {
    minWidth: 28,
    minHeight: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
