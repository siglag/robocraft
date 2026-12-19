import { type ReactNode, useEffect, useRef } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

/** Exponential ease-out: quick to open up, gentle as it settles (the website's --expo-out). */
const EXPO_OUT = Easing.out(Easing.exp);

/**
 * Shows its screen through a circle that grows from the middle until it covers everything, and
 * shrinks back into the middle when `closing` turns true, then calls `onClosed`. The same
 * transition as the website's call screen. The content stays still: only the circle moves.
 */
export function CircleReveal(props: {
  closing: boolean;
  onClosed: () => void;
  children: ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const size = Math.hypot(width, height);
  const p = useSharedValue(reduced ? 1 : 0);
  const { closing } = props;
  const onClosed = useRef(props.onClosed);
  onClosed.current = props.onClosed;

  useEffect(() => {
    if (closing) {
      const done = () => onClosed.current();
      if (reduced) {
        done();
        return;
      }
      p.value = withTiming(0, { duration: 650, easing: EXPO_OUT }, (finished) => {
        if (finished) runOnJS(done)();
      });
    } else {
      p.value = withTiming(1, { duration: reduced ? 0 : 900, easing: EXPO_OUT });
    }
  }, [closing, p, reduced]);

  const circle = useAnimatedStyle(() => {
    const d = size * p.value;
    return {
      width: d,
      height: d,
      borderRadius: d / 2,
      left: width / 2 - d / 2,
      top: height / 2 - d / 2,
    };
  });
  // Counter the circle's movement so the screen inside it stays put.
  const screen = useAnimatedStyle(() => {
    const d = size * p.value;
    return { left: -(width / 2 - d / 2), top: -(height / 2 - d / 2) };
  });

  return (
    <Animated.View style={[styles.circle, circle]} pointerEvents={closing ? 'none' : 'auto'}>
      <Animated.View style={[{ position: 'absolute', width, height }, screen]}>
        {props.children}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  circle: { position: 'absolute', overflow: 'hidden' },
});
