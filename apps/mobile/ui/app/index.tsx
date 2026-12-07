import React from 'react';
import { Platform, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { CUSTOS_DARK_PALETTE } from '@mobile-core/index';
import { App } from '../src/App';

export default function NativeEntryScreen() {
  if (Platform.OS === 'web') {
    return <App />;
  }
  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.center}>
        <Text style={styles.title}>Custos Mobile</Text>
        <Text style={styles.subtitle}>
          Pair with your desktop in Settings → Connection &amp; Sync.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: CUSTOS_DARK_PALETTE.bgCanvas },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { color: CUSTOS_DARK_PALETTE.fgEditor, fontSize: 20, fontWeight: '700' },
  subtitle: { color: CUSTOS_DARK_PALETTE.fgMuted, fontSize: 13, marginTop: 8, textAlign: 'center' },
});
