import React, { useEffect } from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';
import type { PickerStyles } from '../theme/styleKeys';
import type { ThemeTokens } from '../theme/tokens';
import { buildFieldStyles } from './fieldStyles';

interface Props {
  /** The picker's own error first (typed input, out of range), otherwise the screen's. */
  error?: string;
  helperText?: string;
  instruction?: string;
  tokens: ThemeTokens;
  styles?: PickerStyles;
  testID?: string;
}

const BULLET = '• ';
/** "• a\n• b": one message per line, each starting with a bullet. */
const bulletLines = (text: string): string[] | null => {
  const lines = text.split('\n');
  return lines.length > 1 && lines.every((l) => l.startsWith(BULLET))
    ? lines
    : null;
};

/**
 * Helper text, instruction and the error, below the field. The error is
 * announced: a live region on Android, an announcement on iOS.
 */
const FieldMessages: React.FC<Props> = ({
  error,
  helperText,
  instruction,
  tokens,
  styles,
  testID,
}) => {
  const s = buildFieldStyles(tokens);
  // Android reads the live region below; VoiceOver needs the error announced.
  useEffect(() => {
    if (error && Platform.OS === 'ios')
      AccessibilityInfo.announceForAccessibility(error);
  }, [error]);
  if (!error && !helperText && !instruction) return null;
  const errorStyle = [s.message, s.error, styles?.errorText];
  const a11y = {
    testID: testID ? `${testID}-error` : undefined,
    accessibilityLiveRegion: 'polite' as const,
    accessibilityRole: 'alert' as const,
  };
  // Several bulleted messages: one row each, the bullet beside the text, so a
  // wrapped line starts under the text, not under the bullet.
  const renderError = () => {
    const lines = bulletLines(error ?? '');
    if (!lines)
      return (
        <Text {...a11y} style={errorStyle}>
          {error}
        </Text>
      );
    const { margin, marginTop, marginBottom, marginVertical, ...text } =
      StyleSheet.flatten(errorStyle as StyleProp<TextStyle>) ?? {};
    return (
      <View
        {...a11y}
        accessibilityLabel={error}
        style={{ margin, marginTop, marginBottom, marginVertical }}
      >
        {lines.map((line, i) => (
          <View key={`${i}-${line}`} style={local.row}>
            <Text style={text}>{BULLET}</Text>
            <Text style={[text, local.message]}>
              {line.slice(BULLET.length)}
            </Text>
          </View>
        ))}
      </View>
    );
  };
  return (
    <View>
      {helperText ? (
        <Text style={[s.message, s.helper, styles?.helperText]}>
          {helperText}
        </Text>
      ) : null}
      {instruction ? (
        <Text style={[s.message, s.helper, styles?.instructionText]}>
          {instruction}
        </Text>
      ) : null}
      {error ? renderError() : null}
    </View>
  );
};

const local = StyleSheet.create({
  row: { flexDirection: 'row' },
  message: { flex: 1 },
});

export default FieldMessages;
