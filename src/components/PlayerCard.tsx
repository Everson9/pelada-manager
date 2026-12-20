import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import type { PlayerProgress } from '@/src/lib/playerProgress';
import { typography } from '@/src/theme/typography';
import { DRIVER_NATIVO } from '@/src/lib/animacao';
import { motion } from '@/src/theme/motion';

// Jogador Pro cosmetic presets — purely decorative, no gameplay meaning.
// Rendered as a small pulsing crest in the shield's corner (see
// CosmeticCrest below), not a border/ring around the whole card — that
// first attempt fought the frame art's own metallic color per level.
export const CARD_COSMETICS = {
  ouro: { label: 'Ouro', source: require('../../assets/cards/cosmetics/ouro.webp') },
  gelo: { label: 'Gelo', source: require('../../assets/cards/cosmetics/gelo.webp') },
  brasa: { label: 'Brasa', source: require('../../assets/cards/cosmetics/brasa.webp') },
  esmeralda: { label: 'Esmeralda', source: require('../../assets/cards/cosmetics/esmeralda.webp') },
  ametista: { label: 'Ametista', source: require('../../assets/cards/cosmetics/ametista.webp') },
} as const;
export type CardCosmetic = keyof typeof CARD_COSMETICS;

// Bigger than the card on purpose — sits behind it, centered, meant to
// "leak" past the shield's edges. Same color progression as the frames
// (silver→blue→teal→purple→gold), but the art itself gets more elaborate
// per level (haze → rays → crystal shards → flames), not just brighter.
const AURA_FRAMES = [
  require('../../assets/cards/level-01-aura.webp'), require('../../assets/cards/level-02-aura.webp'),
  require('../../assets/cards/level-03-aura.webp'), require('../../assets/cards/level-04-aura.webp'),
  require('../../assets/cards/level-05-aura.webp'), require('../../assets/cards/level-06-aura.webp'),
  require('../../assets/cards/level-07-aura.webp'), require('../../assets/cards/level-08-aura.webp'),
  require('../../assets/cards/level-09-aura.webp'), require('../../assets/cards/level-10-aura.webp'),
];

// Top half (void art + shield border, transparent below where the panel
// piece goes) plus the panel piece (see PANEL_FRAMES below) are ALWAYS
// stacked together, photo or no photo — same two pieces either way, so
// there's only one code path instead of a full-card-vs-split branch.
const TOP_FRAMES = [
  require('../../assets/cards/level-01-top.webp'), require('../../assets/cards/level-02-top.webp'),
  require('../../assets/cards/level-03-top.webp'), require('../../assets/cards/level-04-top.webp'),
  require('../../assets/cards/level-05-top.webp'), require('../../assets/cards/level-06-top.webp'),
  require('../../assets/cards/level-07-top.webp'), require('../../assets/cards/level-08-top.webp'),
  require('../../assets/cards/level-09-top.webp'), require('../../assets/cards/level-10-top.webp'),
];

// The stats panel piece — drawn ON TOP of the photo, same trick a printed
// FIFA card gets for free (the panel is simply the last thing drawn). Its
// own alpha channel carves the panel's real, hand-drawn top edge (organic
// curve, not a straight cut) — no CSS crop/offset math needed, it's just
// stacked as-is over the photo.
const PANEL_FRAMES = [
  require('../../assets/cards/level-01-panel.webp'), require('../../assets/cards/level-02-panel.webp'),
  require('../../assets/cards/level-03-panel.webp'), require('../../assets/cards/level-04-panel.webp'),
  require('../../assets/cards/level-05-panel.webp'), require('../../assets/cards/level-06-panel.webp'),
  require('../../assets/cards/level-07-panel.webp'), require('../../assets/cards/level-08-panel.webp'),
  require('../../assets/cards/level-09-panel.webp'), require('../../assets/cards/level-10-panel.webp'),
];

const TIER: Record<PlayerProgress['tier'], { accent: string; label: string }> = {
  Novato: { accent: '#A9B6B4', label: 'NOVATO' },
  Titular: { accent: '#B9D6E8', label: 'TITULAR' },
  Destaque: { accent: '#44D9D0', label: 'DESTAQUE' },
  Craque: { accent: '#B786FF', label: 'CRAQUE' },
  Lenda: { accent: '#FFD166', label: 'LENDA' },
};

// Panel color/material is baked into each level-NN-panel.webp — picked per
// level against each panel's actual sampled tone (see the color dump used
// while regenerating the v3 art). Needs a re-check any time the artwork is
// regenerated, since these values are tied to the exact images.
const LEVEL_PANEL_TEXT_COLOR = [
  '#12181C', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF',
  '#FFFFFF', '#FFFFFF', '#FFFFFF', '#12181C', '#FFFFFF',
];

// Where the panel art's text-safe zone starts, as % of card height. Same V
// notch shape on all 10 levels (measured directly off the webp alpha):
// opaque from 62.2% at the edges down to 69.6% at the dead center — so 70%
// is the lowest point any level's panel needs, with a hair of buffer, same
// for every card regardless of photo.
const PANEL_TEXT_TOP = 70;

export function PlayerCard({
  name,
  progress,
  photoCutoutUrl,
  cosmetic,
  visualLevel,
  peladaCrestUrl,
}: {
  name: string;
  progress: PlayerProgress;
  /** Background-removed photo (webp) — goes in the void the top-frame piece
   *  reserves for it (see assets/cards/PROMPTS.md and src/lib/cardPhoto.ts).
   *  Undefined/null: that void just stays empty, frame/level/stats still
   *  show normally. */
  photoCutoutUrl?: string | null;
  /** Jogador Pro cosmetic ring key (see CARD_COSMETICS). Undefined/null/
   *  unknown key: no ring, card renders exactly as before this existed. */
  cosmetic?: string | null;
  /** Pro may equip any frame appearance they have already earned; never changes real progress. */
  visualLevel?: number | null;
  peladaCrestUrl?: string | null;
}) {
  const tier = TIER[progress.tier];
  const level = Math.min(10, Math.max(1, visualLevel ?? progress.level, 1));
  const earnedLevel = Math.min(10, Math.max(1, progress.level));
  const displayLevel = Math.min(level, earnedLevel);
  const topFrame = TOP_FRAMES[displayLevel - 1];
  const panelFrame = PANEL_FRAMES[displayLevel - 1];
  const auraFrame = AURA_FRAMES[displayLevel - 1];
  const panelText = LEVEL_PANEL_TEXT_COLOR[displayLevel - 1];
  // Opposite tone from panelText — a shadow only helps if it contrasts with
  // the text itself, not with the (variable, unpredictable) panel behind it.
  const panelTextShadow = panelText === '#FFFFFF' ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.65)';
  const [cardSize, setCardSize] = useState<{ width: number; height: number } | null>(null);
  // 380 is the width the panel band's text was originally tuned against
  // (styles.wrapper's maxWidth). Wherever PlayerCard renders narrower —
  // e.g. the 320px card in MemberProfileModal — fixed pixel font sizes
  // stayed the same absolute size while the tapering shield's "safe" metal
  // area shrank around them, so the bottom stat row spilled past the shield
  // into the transparent background below it. Scaling every panel-band size
  // off the card's own measured width keeps the same proportions at any size.
  const scale = cardSize ? cardSize.width / 380 : 1;
  return (
    <View
      style={styles.wrapper}
      onLayout={(e) => setCardSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {cardSize && <AuraGlow source={auraFrame} level={displayLevel} cardSize={cardSize} />}
      <View accessible accessibilityLabel={`Carta de ${name}, nível ${progress.level}, geral ${progress.overall}`} style={styles.shell}>
      <Image source={topFrame} contentFit="cover" cachePolicy="memory-disk" transition={0} style={StyleSheet.absoluteFill} />
      {photoCutoutUrl && (
        <View style={styles.cutoutStage}>
          <Image
            source={{ uri: photoCutoutUrl }}
            contentFit="cover"
            contentPosition="top"
            cachePolicy="memory-disk"
            transition={120}
            style={styles.cutout}
          />
        </View>
      )}

      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Image source={panelFrame} contentFit="cover" cachePolicy="memory-disk" transition={0} style={StyleSheet.absoluteFill} />
      </View>

      <View style={styles.topRow}>
        <Text style={[styles.overall, { color: tier.accent }]}>{progress.overall}</Text>
        <Text style={styles.overallLabel}>GERAL</Text>
      </View>

      {cardSize &&
        (peladaCrestUrl ? (
          <CosmeticCrest source={{ uri: peladaCrestUrl }} cardSize={cardSize} />
        ) : (
          cosmetic && cosmetic in CARD_COSMETICS && <CosmeticCrest source={CARD_COSMETICS[cosmetic as CardCosmetic].source} cardSize={cardSize} />
        ))}

      {/* Positioned over the panel every frame already has baked in — no
         CSS-drawn background here, just text in a color chosen to contrast
         with THIS level's actual panel tone (see LEVEL_PANEL_TEXT_COLOR). */}
      <View style={styles.panelContent}>
        <Text
          style={[styles.name, { color: panelText, textShadowColor: panelTextShadow, fontSize: 23 * scale, lineHeight: 24 * scale }]}
          numberOfLines={1}
        >
          {name.toUpperCase()}
        </Text>
        <Text style={[styles.level, { color: panelText, textShadowColor: panelTextShadow, fontSize: 12 * scale, marginTop: 2 * scale }]}>
          NÍVEL {progress.level} · {progress.xp} XP
        </Text>
        <View style={[styles.divider, { backgroundColor: panelText, opacity: 0.35, marginVertical: 3 * scale }]} />
        {/* 2 columns x 3 rows, "95 PAC" style — same grid a real card uses,
           built from whatever stats this app actually tracks (no PAC/SHO/DRI
           attributes here, so gols/assistências/desarmes/defesa
           difícil/nota/partidas fill the 6 slots instead). */}
        <View style={styles.statsGrid}>
          <View style={[styles.statsCol, { gap: 1 * scale }]}>
            <StatRow label="GOLS" value={progress.goals} color={panelText} shadowColor={panelTextShadow} scale={scale} />
            <StatRow label="ASSIST." value={progress.assists} color={panelText} shadowColor={panelTextShadow} scale={scale} />
            <StatRow label="DESARMES" value={progress.tackles} color={panelText} shadowColor={panelTextShadow} scale={scale} />
          </View>
          <View style={[styles.statsColDivider, { backgroundColor: panelText, opacity: 0.25, marginHorizontal: 10 * scale }]} />
          <View style={[styles.statsCol, { gap: 1 * scale }]}>
            <StatRow label="DEF. DIF." value={progress.greatSaves} color={panelText} shadowColor={panelTextShadow} scale={scale} />
            <StatRow
              label="NOTA"
              value={progress.averageRating ? progress.averageRating.toFixed(1) : '—'}
              color={panelText}
              shadowColor={panelTextShadow}
              scale={scale}
            />
            <StatRow label="PARTIDAS" value={progress.matchesPlayed} color={panelText} shadowColor={panelTextShadow} scale={scale} />
          </View>
        </View>
      </View>
      </View>
    </View>
  );
}

/** Pulses opacity+scale forever, faster/stronger the higher the level —
 *  the aura art itself already gets more elaborate per level (see
 *  AURA_FRAMES/PROMPTS.md), this just adds the motion on top.
 *
 *  Positioned in real pixels (from the card's own measured onLayout size),
 *  not percentages — percentage left/top/width/height on an absolutely
 *  positioned sibling didn't resolve against the card's own box reliably
 *  here, landing the aura off in a corner of some larger ancestor instead.
 *  Pixels sidestep that entirely. */
function AuraGlow({
  source,
  level,
  cardSize,
}: {
  source: number;
  level: number;
  cardSize: { width: number; height: number };
}) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const t = Math.min(1, Math.max(0, (level - 1) / 9)); // 0 at level 1, 1 at level 10
    const duration = 2600 - t * 1400; // faster pulse at higher levels
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: DRIVER_NATIVO }),
        Animated.timing(pulse, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: DRIVER_NATIVO }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, level]);

  const t = Math.min(1, Math.max(0, (level - 1) / 9));
  const baseOpacity = 0.4 + t * 0.5;
  const pulseAmplitude = 0.08 + t * 0.22;
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [baseOpacity, Math.min(1, baseOpacity + pulseAmplitude)] });
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + 0.03 + t * 0.05] });

  // Square aura, sized off the card's WIDTH, centered over the card using
  // its actual measured width/height (fixes centering on any aspect ratio).
  // The shield shape fills most of its own bounding box, so the aura needs
  // real overhang (2.3x, not 1.65x) to actually peek out around it.
  const auraSize = cardSize.width * 1.9;
  const left = (cardSize.width - auraSize) / 2;
  const top = (cardSize.height - auraSize) / 2;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.aura,
        { width: auraSize, height: auraSize, left, top, opacity, transform: [{ scale }] },
      ]}
    >
      <Image source={source} contentFit="contain" cachePolicy="memory-disk" transition={0} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

/** A small pulsing gem in the shield's top-right corner, opposite the
 *  overall number — a picture-frame border around the whole card (the first
 *  version of this) fought the frame art's own metallic color instead of
 *  accenting it. A single corner seal reads as jewelry on the card, not a
 *  mismatched mat around it. */
function CosmeticCrest({ source, cardSize }: { source: number | { uri: string }; cardSize: { width: number; height: number } }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: motion.celebrate, easing: Easing.inOut(Easing.sin), useNativeDriver: DRIVER_NATIVO }),
        Animated.timing(pulse, { toValue: 0, duration: motion.celebrate, easing: Easing.inOut(Easing.sin), useNativeDriver: DRIVER_NATIVO }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  // Sized off the card's own measured width (like AuraGlow) instead of a
  // fixed pixel size — otherwise the crest reads correctly on the 380px
  // card (minha-carta.tsx) but looks oversized/undersized wherever PlayerCard
  // renders smaller, e.g. the 320px card in MemberProfileModal.
  // Keep the crest inside the shield on every card size (main view and the
  // smaller member-profile preview) instead of relying on fixed pixels.
  const size = cardSize.width * 0.19;
  const top = cardSize.height * 0.12;
  const right = cardSize.width * 0.20;
  return (
    <Animated.View style={[styles.gem, { width: size, height: size, top, right, transform: [{ scale }] }]} pointerEvents="none">
      <Image source={source} contentFit="contain" style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}

function StatRow({
  label,
  value,
  color,
  shadowColor,
  scale,
}: {
  label: string;
  value: number | string;
  color: string;
  shadowColor: string;
  scale: number;
}) {
  return (
    <View style={[styles.statRow, { gap: 4 * scale }]}>
      <Text style={[styles.statValue, { color, textShadowColor: shadowColor, fontSize: 16 * scale, lineHeight: 17 * scale, minWidth: 17 * scale }]}>
        {value}
      </Text>
      <Text
        style={[styles.statLabel, { color, textShadowColor: shadowColor, fontSize: 9 * scale, lineHeight: 10 * scale }]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // No overflow:hidden here (unlike shell) — the aura is meant to spill
  // past the card's own edges, so it needs a home outside the clipped box.
  wrapper: { width: '100%', maxWidth: 380, alignSelf: 'center', position: 'relative' },
  // width/height/left/top set inline per-render in JS (see AuraGlow) from
  // the card's real measured pixel size — just the positioning mode here.
  aura: { position: 'absolute' },
  gem: {
    position: 'absolute',
    zIndex: 1,
  },
  gemFill: { width: '100%', height: '100%' },
  // No backgroundColor on purpose (unlike before auras existed) — the
  // frame art's transparent shield corners are meant to reveal the aura
  // glow sitting behind, not get papered over with a flat page-color fill.
  shell: { width: '100%', maxWidth: 380, alignSelf: 'center', aspectRatio: 0.68, overflow: 'hidden', borderRadius: 28 },
  // Comfortably inside the shield's own curve on every frame (measured
  // top-of-shield offsets ranged ~1%-5% down) — a lower value here floats
  // the number in the transparent margin above the shield instead.
  topRow: { position: 'absolute', top: '7%', left: '10%', zIndex: 1 },
  overall: { fontFamily: typography.display, fontSize: 44, lineHeight: 42, letterSpacing: -0.5, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
  overallLabel: { color: '#FFFFFF', fontFamily: typography.displayBold, fontSize: 10, letterSpacing: 1.5, textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 4 },
  // Tall on purpose, reaching well past where the panel piece's alpha kicks
  // in — the panel image drawn on top (see PANEL_FRAMES) covers anything
  // that runs into its own opaque area, so the photo is free to be scaled
  // down that far for the "coming out from under the panel" look instead of
  // floating in a gap above it.
  // height reaches to 85% — well past PANEL_TEXT_TOP (70%) on purpose, so
  // the photo still runs under the panel's opaque area and reads as
  // "emerging from behind it" (see panelContent's comment) instead of
  // floating in a gap above the panel like a size that stops short of 70%
  // would look.
  cutoutStage: { position: 'absolute', top: '12%', width: '76%', height: '73%', alignSelf: 'center', overflow: 'hidden' },
  cutout: { width: '100%', height: '100%' },
  // flex-start, not center: the shield tapers to a point toward the card's
  // bottom, so packing content against the TOP of this band (right where
  // the panel starts, its widest point) keeps everything — especially the
  // stats grid, the lowest/narrowest row — inside the actual metal, instead
  // of centering the block further down into the taper where it overflows.
  panelContent: { position: 'absolute', top: `${PANEL_TEXT_TOP}%`, bottom: '4%', left: '3%', right: '3%', alignItems: 'center', justifyContent: 'flex-start', zIndex: 1 },
  // Name is the biggest text on the card, but level/stat labels are bold
  // too now — the thin Medium weight was hard to read at small render
  // sizes (e.g. the card shown inside MemberProfileModal).
  name: { fontFamily: 'Rajdhani_700Bold', fontSize: 23, lineHeight: 24, letterSpacing: 1, maxWidth: '100%', textShadowRadius: 3 },
  level: { fontFamily: 'Rajdhani_700Bold', fontSize: 12, marginTop: 2, letterSpacing: 0.7, textShadowRadius: 3 },
  divider: { width: '60%', height: 1, marginVertical: 3 },
  // No flex:1 here on purpose — fit-content width per column instead of
  // stretching to half the row, so the two columns huddle close around the
  // center divider instead of spreading out toward the card's edges.
  statsGrid: { flexDirection: 'row', width: '100%', justifyContent: 'center' },
  statsCol: { gap: 1 },
  statsColDivider: { width: 1, marginHorizontal: 10 },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statValue: { fontFamily: typography.displayBold, fontSize: 16, lineHeight: 17, minWidth: 17, textShadowRadius: 2 },
  statLabel: {
    flexShrink: 1,
    fontFamily: 'Rajdhani_700Bold',
    fontSize: 9,
    lineHeight: 10,
    letterSpacing: 0.2,
    textShadowRadius: 2,
  },
});
