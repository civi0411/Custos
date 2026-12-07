import React from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { CUSTOS_DARK_PALETTE } from '@mobile-core/index';

export default function MobileRootLayout() {
  return (
    <>
      <StatusBar style="light" backgroundColor={CUSTOS_DARK_PALETTE.bgCanvas} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: CUSTOS_DARK_PALETTE.bgCanvas },
        }}
      />
    </>
  );
}
