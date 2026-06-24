import React, { useState, useRef, useEffect, useContext } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';
import { apiPost, saveTokens, apiGet, loginMagic, registerMagic, resendVerification, magicLogin } from '../api/client';
import { AuthContext } from '../context/AuthContext';
import { setCurrentUserId } from '../context/CallContext';
import { AuthIllustration } from '../components/AuthIllustration';
import { authTheme } from '../theme/authTheme';
import { buildPushTokenBody, registerForPushNotifications } from '../services/notificationService';
import { VoiceFormAssistant, AssistantField } from '../components/VoiceFormAssistant';

const { colors, radius, spacing } = authTheme;

const ROLE_MAP: Record<string, string> = {
  'visually impaired': 'visually_impaired',
  'visually_impaired': 'visually_impaired',
  visual: 'visually_impaired',
  blind: 'visually_impaired',
  impaired: 'visually_impaired',
  child: 'child',
  kid: 'child',
  parent: 'parent',
  guardian: 'parent',
  admin: 'admin',
  administrator: 'admin',
};

const REGISTER_FIELDS: AssistantField[] = [
  { key: 'role', prompt: 'What is your role? Say Visually Impaired, Child, Parent, or Admin.' },
  { key: 'full_name', prompt: 'What is your full name?', process: (t) => t.trim() },
  { key: 'email', prompt: 'Please say your email address.' },
  { key: 'phone_number', prompt: 'What is your phone number? Say each digit clearly.', process: (t) => t.replace(/\s+/g, '').replace(/[^0-9+]/g, '') },
];

const ROLES = [
  { id: 'visually_impaired', label: 'Visually Impaired', icon: 'eye-off-outline' },
  { id: 'child', label: 'Child', icon: 'happy-outline' },
  { id: 'parent', label: 'Parent', icon: 'people-outline' },
  { id: 'admin', label: 'Admin', icon: 'shield-checkmark-outline' },
] as const;

function FieldInput({
  label,
  icon,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  secureTextEntry,
  rightIcon,
  onRightIconPress,
  autoCapitalize,
  inputRef,
}: any) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputRow}>
        <Ionicons name={icon as any} size={18} color={colors.label} style={styles.leadingIcon} />
        <TextInput
          ref={inputRef}
          style={styles.inputFlex}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.placeholder}
          keyboardType={keyboardType}
          secureTextEntry={secureTextEntry}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
        />
        {rightIcon && (
          <TouchableOpacity onPress={onRightIconPress} hitSlop={8}>
            <Ionicons name={rightIcon as any} size={20} color={colors.placeholder} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

export function CreateAccountScreen({ navigation, route }: any) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState('visually_impaired');
  const [agreed, setAgreed] = useState(true); // مفعّل تلقائياً لدعم الفويس والـ UX
  const [loading, setLoading] = useState(false);
  const auth = useContext(AuthContext);

  const isMagicMode = role === 'visually_impaired';
  const [verificationSent, setVerificationSent] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const ttsSpoken = useRef(false);

  const voiceAutoStart = route?.params?.voiceStart === true;
  const [showVoiceAssistant, setShowVoiceAssistant] = useState(voiceAutoStart);

  const passwordInputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (verificationSent && !ttsSpoken.current) {
      ttsSpoken.current = true;
      Speech.speak(`Verification email sent to ${registeredEmail}. Please check your inbox.`, { rate: 0.85 });
    }
  }, [verificationSent, registeredEmail]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setInterval(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(id);
  }, [resendCooldown]);

  const handleFieldUpdate = (key: string, value: string) => {
    if (key === 'role') setRole(value);
    else if (key === 'full_name') setFullName(value);
    else if (key === 'email') setEmail(value);
    else if (key === 'phone_number') setPhone(value);
  };

  const handleRegister = async () => {
    if (!fullName || !email || !phone || (!isMagicMode && !password)) {
      Alert.alert('خطأ', 'برجاء ملء جميع البيانات المطلوبة');
      return;
    }

    setLoading(true);
    try {
      const pushRegistration = await registerForPushNotifications();
      let response: Response | null = null;
      let data: unknown = null;

      if (isMagicMode) {
        const result = await registerMagic({
          full_name: fullName,
          email,
          phone_number: phone,
          role,
          ...buildPushTokenBody(pushRegistration.token),
        });
        response = result.response;
        data = result.data;
      } else {
        const result = await apiPost('/users/register/', {
          full_name: fullName,
          email,
          password,
          phone_number: phone,
          role,
          ...buildPushTokenBody(pushRegistration.token),
        }, false);
        response = result.response;
        data = result.data;
      }

      if (response?.ok && data && typeof data === 'object') {
        const respData = data as { email?: string; magic_link_deep?: string; magic_link_http?: string };
        const magicToken = isMagicMode && respData.magic_link_deep
          ? respData.magic_link_deep.split('/').pop()
          : null;

        if (magicToken) {
          // Magic mode: auto-login and go straight to Home
          const { response: loginRes, data: loginData } = await magicLogin(magicToken);
          if (loginRes?.ok && loginData?.access) {
            await saveTokens({ access: loginData.access, refresh: loginData.refresh });
            const userData = loginData as any;
            if (userData?.user) {
              await AsyncStorage.setItem('user_profile', JSON.stringify(userData.user));
            }
            if (userData?.user?.id) {
              setCurrentUserId(userData.user.id);
            }
            auth?.setUser?.(userData.user);
            navigation.replace('Home');
            return; // skip verification screen
          }
        }

        setRegisteredEmail(respData.email || email);
        setVerificationSent(true);
        ttsSpoken.current = false;
      } else {
        const apiMessage = (data && typeof data === 'object' && ('message' in data || 'detail' in data || 'error' in data))
          ? String((data as any).message || (data as any).detail || (data as any).error)
          : 'حدث خطأ في التسجيل';
        Alert.alert('فشل التسجيل', apiMessage);
      }
    } catch (error: any) {
      Alert.alert('خطأ في الاتصال', error?.message || 'تعذر الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || resending) return;
    setResending(true);
    try {
      if (isMagicMode) {
        const { response, data } = await loginMagic(registeredEmail);
        if (response?.ok) Speech.speak('Magic link sent. Please check your inbox.', { rate: 0.85 });
        else Alert.alert('Error', (data as any)?.error || 'Failed to send magic link.');
      } else {
        const { response, data } = await resendVerification(registeredEmail);
        if (response?.ok) Speech.speak('Verification email resent. Please check your inbox.', { rate: 0.85 });
        else Alert.alert('Error', (data as any)?.error || 'Failed to resend verification.');
      }
    } catch {
      Alert.alert('Error', 'Network error.');
    } finally {
      setResending(false);
      setResendCooldown(60);
    }
  };

  // ── شاشة واجهة تأكيد الإيميل المدموجة بستايلك الروعة ──
  if (verificationSent) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.verificationContainer}>
          <View style={[styles.card, { marginTop: 0, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card, alignItems: 'center', paddingVertical: 40 }]}>
            <Ionicons name="mail-unread-outline" size={72} color={colors.gradientStart} style={{ marginBottom: 16 }} />
            <Text style={styles.title}>{isMagicMode ? 'Magic Link Sent' : 'Verify Your Email'}</Text>
            <Text style={styles.verificationText}>
              {isMagicMode
                ? `A magic link has been sent to\n${registeredEmail}\n\nTap it to automatically log in.`
                : `A verification email has been sent to\n${registeredEmail}\n\nPlease check your inbox to activate account.`}
            </Text>

            <TouchableOpacity
              style={[styles.resendBtn, (resendCooldown > 0 || resending) && styles.resendBtnDisabled]}
              onPress={handleResend}
              disabled={resendCooldown > 0 || resending}
            >
              <Ionicons name="refresh-outline" size={18} color={resendCooldown > 0 ? colors.textSecondary : colors.gradientStart} />
              <Text style={[styles.resendText, resendCooldown > 0 && styles.resendTextDisabled]}>
                {resending ? 'Sending...' : resendCooldown > 0 ? `Resend in ${resendCooldown}s` : isMagicMode ? 'Resend magic link' : 'Resend verification email'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={{ marginTop: 20 }} onPress={() => navigation.replace('Login')}>
              <Text style={styles.bold}>Back to Login</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.container}>
          <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            
            {/* القالب الجمالي بتاعك الأصلي */}
            <View style={styles.header}>
              <Text style={styles.logoText}>trusty.</Text>
              <AuthIllustration size={120} />
            </View>

            <View style={styles.card}>
              <Text style={styles.title}>Create Account</Text>

              {/* مساعد الصوت المدمج من الفرونت */}
              {showVoiceAssistant ? (
                <VoiceFormAssistant
                  fields={REGISTER_FIELDS}
                  onFieldUpdate={handleFieldUpdate}
                  onComplete={() => {
                    setShowVoiceAssistant(false);
                    setTimeout(() => passwordInputRef.current?.focus(), 300);
                  }}
                  roleMap={ROLE_MAP}
                  autoStart={voiceAutoStart}
                  prelude="Let's create your account. I need your role, name, email, and phone number."
                />
              ) : (
                <TouchableOpacity style={styles.voiceStartRow} onPress={() => setShowVoiceAssistant(true)} activeOpacity={0.8}>
                  <Ionicons name="mic-outline" size={18} color={colors.gradientStart} />
                  <Text style={styles.voiceStartText}>Fill form by voice</Text>
                </TouchableOpacity>
              )}

              <Text style={styles.sectionLabel}>Select Your Role</Text>
              <View style={styles.roleGrid}>
                {ROLES.map(item => {
                  const active = role === item.id;
                  return (
                    <TouchableOpacity key={item.id} style={[styles.roleBox, active && styles.roleBoxActive]} onPress={() => setRole(item.id)} activeOpacity={0.85}>
                      <View style={[styles.iconCircle, active && styles.iconCircleActive]}>
                        <Ionicons name={item.icon as any} size={20} color={active ? colors.label : colors.textSecondary} />
                      </View>
                      <Text numberOfLines={1} style={[styles.roleLabel, active && styles.roleLabelActive]}>{item.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <FieldInput label="Full Name" icon="person-outline" value={fullName} onChangeText={setFullName} placeholder="Enter your name" autoCapitalize="words" />
              <FieldInput label="Email" icon="mail-outline" value={email} onChangeText={setEmail} placeholder="Enter your email" keyboardType="email-address" autoCapitalize="none" />
              <FieldInput label="Phone Number" icon="call-outline" value={phone} onChangeText={setPhone} placeholder="01xxxxxxxxx" keyboardType="phone-pad" />

              {!isMagicMode && (
                <FieldInput inputRef={passwordInputRef} label="Password" icon="lock-closed-outline" value={password} onChangeText={setPassword} placeholder="Create a password" secureTextEntry={!showPassword} rightIcon={showPassword ? 'eye-outline' : 'eye-off-outline'} onRightIconPress={() => setShowPassword(v => !v)} />
              )}

              <TouchableOpacity style={styles.checkboxRow} onPress={() => setAgreed(!agreed)} activeOpacity={0.7}>
                <View style={[styles.checkbox, agreed && styles.checkboxChecked]}>
                  {agreed && <Ionicons name="checkmark" size={15} color="#fff" />}
                </View>
                <Text style={styles.termsText}>I agree to the <Text style={styles.link}>Terms of Service</Text></Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.primaryBtn, (!agreed || loading) && styles.primaryBtnDisabled]} onPress={handleRegister} disabled={!agreed || loading} activeOpacity={0.85}>
                <LinearGradient colors={[colors.gradientStart, colors.gradientEnd]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.gradientFill}>
                  <Text style={styles.primaryBtnText}>{loading ? 'Creating Account...' : isMagicMode ? 'Send Magic Link' : 'Create Account'}</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.footerLink} onPress={() => navigation.goBack()}>
              <Text style={styles.footerText}>Already have an account? <Text style={styles.bold}>Login</Text></Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </TouchableWithoutFeedback>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.pageBackground },
  container: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingBottom: 32 },
  header: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  logoText: { fontSize: 32, fontWeight: '800', color: colors.textPrimary, marginBottom: 8 },
  card: { backgroundColor: colors.card, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, marginTop: -18, paddingHorizontal: 24, paddingTop: 30, paddingBottom: 16, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.04, shadowRadius: 16, elevation: 6, width: '100%' },
  title: { fontSize: 26, fontWeight: '700', marginBottom: 20, color: colors.textPrimary },
  sectionLabel: { fontSize: 13, fontWeight: '700', color: colors.label, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.4 },
  roleGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: spacing.md, gap: 10 },
  roleBox: { width: '47%', alignItems: 'center', paddingVertical: 14, borderRadius: radius.input, borderWidth: 1.5, borderColor: colors.inputBorder, backgroundColor: '#FBF9FE' },
  roleBoxActive: { backgroundColor: colors.card, borderColor: colors.gradientStart },
  iconCircle: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#EFEAF7', alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  iconCircleActive: { backgroundColor: '#F1E6FA' },
  roleLabel: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, textAlign: 'center' },
  roleLabelActive: { color: colors.label },
  field: { marginBottom: spacing.md },
  label: { fontSize: 14, fontWeight: '600', color: colors.label, marginBottom: 8 },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: colors.inputBorder, backgroundColor: colors.inputBackground, borderRadius: radius.input, paddingHorizontal: 16 },
  leadingIcon: { marginRight: 10 },
  inputFlex: { flex: 1, paddingVertical: 14, fontSize: 15, color: colors.textPrimary },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4, marginBottom: 22, gap: 10 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.inputBorder, alignItems: 'center', justifyContent: 'center' },
  checkboxChecked: { backgroundColor: colors.gradientStart, borderColor: colors.gradientStart },
  termsText: { fontSize: 14, color: colors.textPrimary, flexShrink: 1 },
  link: { color: colors.label, fontWeight: '700' },
  primaryBtn: { borderRadius: radius.button, overflow: 'hidden' },
  primaryBtnDisabled: { opacity: 0.5 },
  gradientFill: { height: 56, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  footerLink: { marginTop: 24, alignItems: 'center' },
  footerText: { color: colors.textSecondary, fontSize: 15 },
  bold: { fontWeight: '700', color: colors.label },
  voiceStartRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F6F2FC', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, marginBottom: 16, alignSelf: 'flex-start' },
  voiceStartText: { color: colors.gradientStart, fontSize: 14, fontWeight: '600' },
  verificationContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  verificationText: { fontSize: 15, color: colors.textSecondary, textAlign: 'center', lineHeight: 22, marginVertical: 20 },
  resendBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 12, borderWidth: 1.5, borderColor: colors.gradientStart, width: '100%' },
  resendBtnDisabled: { borderColor: colors.inputBorder },
  resendText: { fontSize: 14, fontWeight: '600', color: colors.gradientStart },
  resendTextDisabled: { color: colors.textSecondary },
});