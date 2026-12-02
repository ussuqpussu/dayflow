import type { CapacitorConfig } from '@capacitor/cli'

// Android-версия: то же приложение из dist, напоминания через локальные уведомления.
const config: CapacitorConfig = {
  appId: 'com.ussuqpussu.dayflow',
  appName: 'DayFlow',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_icon', iconColor: '#FFFFFF' },
  },
}

export default config
