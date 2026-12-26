const ACCENTS = {
  red: {
    light: {
      squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
      portrait: ['#F7D9D4', '#F3B4AB', '#EA8278', '#E1141A', '#B80E14', '#8C090D', '#580508'],
      accent: '#E1141A',
      accentSoft: '#F7C6BF',
    },
    dark: {
      squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
      portrait: ['#3A0B0D', '#5A0D12', '#7D1015', '#A81219', '#D1141B', '#E1141A', '#FF5A5E'],
      accent: '#FF5A5E',
      accentSoft: '#5A0D12',
    },
  },
  blue: {
    light: {
      squares: ['#E2E8F0', '#BFDBFE', '#60A5FA', '#2563EB', '#1E3A8A'],
      portrait: ['#DBEAFE', '#93C5FD', '#60A5FA', '#2563EB', '#1D4ED8', '#1E40AF', '#1E3A8A'],
      accent: '#2563EB',
      accentSoft: '#BFDBFE',
    },
    dark: {
      squares: ['#0F172A', '#1E3A5F', '#1D4ED8', '#3B82F6', '#93C5FD'],
      portrait: ['#172554', '#1E3A8A', '#1E40AF', '#1D4ED8', '#2563EB', '#3B82F6', '#60A5FA'],
      accent: '#60A5FA',
      accentSoft: '#1E3A8A',
    },
  },
};

export function getTheme(mode, accentName = 'red') {
  const accent = ACCENTS[accentName] ?? ACCENTS.red;
  if (mode === 'dark') {
    return {
      mode: 'dark',
      card: '#140A0B',
      border: '#2E1A1C',
      text: '#FBF3EC',
      secondary: '#A98F8B',
      surface: '#1D0F10',
      ...accent.dark,
    };
  }
  return {
    mode: 'light',
    card: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    secondary: '#7A5E5A',
    surface: '#F5E8E2',
    ...accent.light,
  };
}
