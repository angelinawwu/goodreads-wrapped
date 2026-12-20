import { IBM_Plex_Mono, Pinyon_Script, Playfair_Display, UnifrakturCook, UnifrakturMaguntia } from 'next/font/google';
import localFont from 'next/font/local';

const display = Playfair_Display({ subsets: ['latin'], variable: '--font-display', style: ['normal', 'italic'], display: 'swap' });
const blackletter = UnifrakturMaguntia({ subsets: ['latin'], weight: '400', variable: '--font-blackletter', display: 'swap' });
const cook = UnifrakturCook({ subsets: ['latin'], weight: '700', variable: '--font-blackletter-cook', display: 'swap' });
const script = Pinyon_Script({ subsets: ['latin'], weight: '400', variable: '--font-script', display: 'swap' });
const aktura = localFont({ src: '../../public/fonts/Aktura-Regular.woff2', weight: '400', variable: '--font-aktura', display: 'swap' });
const avestrava = localFont({ src: '../../public/fonts/Avestrava Regular Personal Use Only.ttf', weight: '400', variable: '--font-avestrava', display: 'swap' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-mono-plex', display: 'swap' });

/** Applied to the editor root so every face below resolves. */
export const fontVariables = [display.variable, blackletter.variable, cook.variable, script.variable, aktura.variable, avestrava.variable, mono.variable].join(' ');

/** Newsreader and Bricolage come from the root layout. */
export const FONTS = [
  { id: 'display', label: 'Playfair', css: 'var(--font-display)', weights: [400, 500, 600, 700, 800, 900] },
  { id: 'serif', label: 'Newsreader', css: 'var(--font-serif)', weights: [300, 400, 500, 600, 700, 800] },
  { id: 'sans', label: 'Bricolage', css: 'var(--font-sans)', weights: [300, 400, 500, 600, 700, 800] },
  { id: 'blackletter', label: 'Fraktur', css: 'var(--font-blackletter)', weights: [400] },
  { id: 'cook', label: 'Fraktur Cook', css: 'var(--font-blackletter-cook)', weights: [700] },
  { id: 'script', label: 'Pinyon', css: 'var(--font-script)', weights: [400] },
  { id: 'aktura', label: 'Aktura', css: 'var(--font-aktura)', weights: [400] },
  { id: 'avestrava', label: 'Avestrava', css: 'var(--font-avestrava)', weights: [400] },
  { id: 'mono', label: 'Plex Mono', css: 'var(--font-mono-plex)', weights: [400, 500, 600] },
] as const;

export const fontCss = (id: string) => FONTS.find((f) => f.id === id)?.css ?? FONTS[0].css;
