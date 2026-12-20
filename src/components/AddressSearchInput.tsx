import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { searchAddress, type AddressResult } from '@/src/lib/geocode';
import { colors, radii } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

interface AddressSearchInputProps {
  value: string;
  onChangeText: (text: string) => void;
  onSelectPlace: (result: AddressResult) => void;
  placeholder?: string;
  inputStyle?: any;
  placeholderTextColor?: string;
}

/** Free-text address / CEP search-as-you-type. Typing keeps the field a plain
 * text input (so manual/slang locations like "torre" still work) — picking a
 * suggestion additionally attaches real coordinates for the map + weather. */
export function AddressSearchInput({
  value,
  onChangeText,
  onSelectPlace,
  placeholder,
  inputStyle,
  placeholderTextColor,
}: AddressSearchInputProps) {
  const [results, setResults] = useState<AddressResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!open || value.trim().length < 3) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const requestId = ++requestIdRef.current;
    debounceRef.current = setTimeout(async () => {
      const found = await searchAddress(value);
      if (requestIdRef.current === requestId) {
        setResults(found);
        setLoading(false);
      }
    }, 400);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [value, open]);

  return (
    <View>
      <TextInput
        style={inputStyle}
        value={value}
        onChangeText={(text) => {
          onChangeText(text);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor}
      />
      {open && (loading || results.length > 0) && (
        <View style={styles.dropdown}>
          {loading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : (
            results.map((r, i) => (
              <Pressable accessibilityRole="button"
                key={`${r.lat},${r.lon},${i}`}
                style={({ pressed }) => [styles.option, pressed && styles.optionActive]}
                onPress={() => {
                  onChangeText(r.label);
                  onSelectPlace(r);
                  setOpen(false);
                }}
              >
                <Text style={styles.optionText} numberOfLines={2}>
                  {r.label}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dropdown: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    marginTop: 4,
    overflow: 'hidden',
    zIndex: 20,
  },
  loadingRow: { padding: 12, alignItems: 'center' },
  option: { paddingHorizontal: 14, paddingVertical: 10 },
  optionActive: { backgroundColor: colors.primaryMuted },
  optionText: { color: colors.textPrimary, fontSize: fontSizes.label },
});
