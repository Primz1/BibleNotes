import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

type Props = {
  size?: number;
  color: string;
};

/**
 * Staggered bar spinner adapted from 21st.dev (sshahaider/spinner-1)
 * for React Native — no Whisper/model jargon in the UI that wraps it.
 */
export function InkSpinner({ size = 22, color }: Props) {
  const spins = useMemo(
    () => Array.from({ length: 5 }, () => new Animated.Value(0)),
    []
  );
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const loops = spins.map((v, i) =>
      Animated.loop(
        Animated.timing(v, {
          toValue: 1,
          duration: 1000,
          delay: i * 100,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      )
    );
    loops.forEach((l) => l.start());
    return () => {
      mounted.current = false;
      loops.forEach((l) => l.stop());
    };
  }, [spins]);

  const barW = Math.max(2, size * 0.2);
  const barH = Math.max(2, size * 0.075);

  return (
    <View style={{ width: size, height: size }}>
      {spins.map((v, i) => {
        const rotate = v.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', '360deg'],
        });
        return (
          <Animated.View
            key={i}
            style={[
              StyleSheet.absoluteFill,
              styles.layer,
              { transform: [{ rotate }] },
            ]}>
            <View
              style={{
                width: barW,
                height: barH,
                borderRadius: 99,
                backgroundColor: color,
              }}
            />
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
});
