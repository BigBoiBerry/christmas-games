import type { AvatarPreset, PlayerProfile, RoundInfo, ServerToPhone } from '../../shared/protocol';
import { icon } from './icons';
import pip from './pip.svg';

export type Status = Extract<ServerToPhone, { t: 'status' }>;
export type Show = Extract<ServerToPhone, { t: 'show' }>;
export const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const mascot = `<img class="mascot" src="${pip}" alt="">`;
const brand = `<h1 class="logo">Christmas<span>Games</span></h1>`;
const camera = `<button class="primary" data-action="camera">${icon('camera')} Take a selfie</button>`;
const kicker = (text: string) => `<div class="kicker">${icon('star')}${text}${icon('star')}</div>`;
const retake = `<button class="link" data-action="camera">${icon('camera')}Retake</button>`;
export function card(heading: string, content: string, name = '') {
  return `<section class="screen ${name}"><div class="heading">${heading}</div><div class="card">${content}</div></section>`;
}

function portrait(profile: Pick<PlayerProfile, 'name' | 'avatar'>, style = '') {
  const { portraitUrl, faceUrl, photoUrl } = profile.avatar;
  const path = portraitUrl || faceUrl || photoUrl;
  return `<div class="portrait ${style}"><img src="${path ? escape(path) : pip}" alt="${escape(profile.name)}"></div>`;
}

export function join(room: string, name: string, busy: boolean, warning: string) {
  const fields = room
    ? `<button type="button" class="room" data-action="room">Room <b>${escape(room)}</b>${icon('edit')}</button>
      <label>Your name<input required name="name" value="${escape(name)}" placeholder="Enter your name" autocomplete="nickname" autocapitalize="words" enterkeyhint="go"></label>`
    : `<label>Room code<input required name="room" autocomplete="off" placeholder="ABCD" maxlength="4" pattern="[A-Za-z]{4}" enterkeyhint="next" autocapitalize="characters"></label>
      <p>Find the four letters on the TV.</p>`;
  return card(brand + mascot, `<form>${fields}
    ${warning ? `<p class="warning" role="alert">${escape(warning)}</p>` : ''}
    <button class="primary" ${busy ? 'disabled' : ''}>${busy ? 'Joining…' : room ? 'Join the games' : 'Continue'} ${icon('arrow')}</button>
    </form>`, 'join');
}

export function editor() {
  return card(`${kicker('Position your selfie')}
    <div class="preview editor-view"><canvas></canvas>
      <div class="guide"></div>
      <svg class="shoulders" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="M8 100C10 84 27 76 41 74M92 100c-2-16-19-24-33-26"/></svg>
    </div>`,
    `<p>Drag to move, pinch to zoom. Fit your head inside the circle.</p>
     <div class="zoom"><span aria-hidden="true">−</span><input type="range" min="0" max="1000" value="0" aria-label="Zoom"><span aria-hidden="true">+</span>
       <button class="round" data-action="rotate" aria-label="Rotate photo">${icon('rotate')}</button></div>
     <button class="primary" data-action="upload">Use photo ${icon('arrow')}</button>${retake}`, 'check editor');
}

export function character(you: PlayerProfile, presets: AvatarPreset[], busy: boolean) {
  if (busy || you.avatar.status === 'pending') return card(
    `<div class="working">${mascot}</div>`, `<h2>Elf at work!</h2><p>${escape(you.avatar.message || 'Making your character…')}</p><div class="progress"></div>
    <button class="link" data-action="accept">Wait in the lobby</button>`, 'progress-screen');
  if (you.avatar.status === 'ready' || you.avatar.status === 'failed') {
    const failed = you.avatar.status === 'failed';
    return card(kicker(failed ? 'Selfie update' : 'Meet your character') + portrait(you),
      `<h2>${escape(you.name)}</h2>${failed ? `<p>${escape(you.avatar.message || 'We couldn’t make your portrait. You can still play!')}</p>` : ''}
       <button class="primary" data-action="accept">To the lobby ${icon('arrow')}</button>${retake}`, 'confirm');
  }
  const options = presets.filter(p => !p.claimedBy);
  const grid = options.map(p => `<button class="option" data-preset="${escape(p.id)}">${portrait(p)}<span>${escape(p.name)}</span></button>`).join('');
  return card(`${kicker('Your character')}${options.length ? '<h2>Is this you?</h2>' : mascot}`,
    options.length ? `<div class="grid">${grid}</div><div class="or">or</div>${camera}
        <button class="link" data-action="accept">Skip for now</button>`
      : `<h2>Hi, ${escape(you.name)}!</h2><p>Take a selfie to turn yourself into a Christmas character.</p>${camera}
        <button class="link" data-action="accept">Skip for now</button>`, 'choose');
}

const emotes = (['wave', 'dance', 'laugh', 'cry'] as const).map(e =>
  `<button class="emote" data-emote="${e}">${icon(e)}${e}</button>`).join('');
export function lobby(you: PlayerProfile, vip: boolean) {
  return card(`${kicker('Lobby')}${portrait(you)}<h2 class="name">${escape(you.name)}</h2>`,
    `${vip ? `<button class="primary" data-action="start">${icon('crown')}Start the show!</button>` : '<h3>Waiting for the host…</h3>'}
    <div class="emotes">${emotes}</div>
    ${you.avatar.status === 'pending' ? `<p>${escape(you.avatar.message || 'Making your character…')}</p>` :
      you.avatar.status === 'none' ? '<button class="link" data-action="character">Choose a character</button>' : retake}`, 'lobby');
}

export function intro(round?: RoundInfo) {
  const controls = (['move', 'jump', 'dive', 'grab'] as const).map(key =>
    `<div class="${key}">${icon(key)}${key === 'grab' ? 'Hold grab' : key}</div>`).join('');
  return card(`${kicker(round ? `Round ${round.index} of ${round.total}` : 'Up next')}
    <h2>${escape(round?.title || 'Ready?')}</h2><p>${escape(round?.tagline || '')}</p>`,
    `<h3>How to play</h3><p>${escape(round?.howTo || 'Watch the TV for instructions.')}</p>
     <div class="controls">${controls}</div>`, 'intro');
}

export function hostGone(offline: boolean) {
  return card(mascot, `<h2>${offline ? 'Reconnecting…' : 'TV disconnected'}</h2>
    <p>${offline ? 'Check your Wi-Fi. We’ll keep trying.' : 'Your spot is saved. Waiting for the host to return…'}</p>
    <div class="progress"></div>`, 'gone');
}

function ordinal(n: number) {
  const suffix = (n % 100 >= 11 && n % 100 <= 13) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}<sup>${suffix}</sup>`;
}

export function results(you: PlayerProfile, phase: Show['phase'], status?: Status) {
  const finish = phase === 'playing';
  const podium = phase === 'final-podium';
  const won = status?.status === 'finished';
  const heading = finish ? won ? 'Finished!' : status?.status === 'eliminated' ? 'Eliminated' : 'Spectating'
    : podium ? 'Final podium' : phase === 'standings' ? 'Standings' : 'Round results';
  const cheer = finish ? '<h3>Cheer them on!</h3>' : '';
  const points = !finish && status?.score !== undefined ? `<h3>${status.score} ${status.score === 1 ? 'point' : 'points'}</h3>` : '';
  return card(`${kicker(heading)}${podium && status?.place === 1 ? icon('crown') : ''}${portrait(you)}<h2 class="name">${escape(you.name)}</h2>`,
    `${status?.place ? `<div class="place">${ordinal(status.place)}</div>` : ''}
     ${points || cheer || '<h3>Watch the TV!</h3>'}<div class="emotes">${emotes}</div>`,
    `result ${!finish || won ? 'celebrate' : ''}`);
}
