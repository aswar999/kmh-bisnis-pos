import React from 'react';
import { KeyboardAvoidingView } from 'react-native';
import { A11yForm } from './A11yPrimitives';

/** Pembungkus isi tab: keyboard tidak menutupi kolom, dan kolom isian berantai "Berikutnya". */
export const TabScreen: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
    <A11yForm>{children}</A11yForm>
  </KeyboardAvoidingView>
);
