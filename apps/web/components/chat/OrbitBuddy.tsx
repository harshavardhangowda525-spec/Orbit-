'use client';

import { useId } from 'react';

export type BuddyMood = 'idle' | 'listen' | 'think' | 'talk' | 'happy';

/**
 * Orbit's mascot: the white planet from the Orbit logo, with a face, its ring and
 * a moon in the colour of the Crew member you are talking to. It reacts:
 * listen = looks down at what you type, think = rocks and looks around,
 * talk = mouth moves, happy = closed-eye smile and a little jump.
 */
export function OrbitBuddy({ mood = 'idle', moon = '#5EE0B5', size = 160, label }: { mood?: BuddyMood; moon?: string; size?: number; label?: string }) {
  const id = useId().replace(/:/g, '');
  const busy = mood === 'think' || mood === 'talk';
  return (
    <svg
      className={`buddy buddy-${mood}`}
      width={size}
      height={size * 0.8}
      viewBox="-80 -64 160 128"
      role="img"
      aria-label={label}
      style={{ overflow: 'visible', filter: `drop-shadow(0 0 22px ${busy ? `${moon}99` : 'rgba(169,155,255,.45)'})` }}
    >
      <defs>
        <radialGradient id={`b${id}`} cx="38%" cy="32%" r="72%">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset=".45" stopColor="#F6F4FF" />
          <stop offset=".8" stopColor="#DCD6FF" />
          <stop offset="1" stopColor="#B9AEFF" />
        </radialGradient>
        <radialGradient id={`s${id}`} cx="30%" cy="25%" r="85%">
          <stop offset=".55" stopColor="rgba(60,40,160,0)" />
          <stop offset="1" stopColor="rgba(60,40,160,.28)" />
        </radialGradient>
        <linearGradient id={`r${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#CFC8FF" />
          <stop offset=".5" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#CFC8FF" />
        </linearGradient>
        <filter id={`f${id}`}><feGaussianBlur stdDeviation="2.2" /></filter>
        <filter id={`d${id}`}><feGaussianBlur stdDeviation="3.5" /></filter>
      </defs>
      <ellipse className="buddy-shadow" cx="0" cy="56" rx="30" ry="4.5" fill="#000" opacity=".55" filter={`url(#d${id})`} />
      <g className="buddy-float">
        <g className="buddy-body">
          <g transform="rotate(-18)">
            <path d="M -68 0 A 68 19 0 0 1 68 0" fill="none" stroke={`url(#r${id})`} strokeWidth="7" strokeLinecap="round" opacity=".75" />
          </g>
          <circle r="38" fill={`url(#b${id})`} />
          <circle r="38" fill={`url(#s${id})`} />
          <ellipse cx="-13" cy="-20" rx="11" ry="6" fill="#FFF" opacity=".95" transform="rotate(-28 -13 -20)" filter={`url(#f${id})`} />
          <circle cx="-24" cy="-8" r="2" fill="#FFF" opacity=".9" />
          <g className="buddy-face">
            <g className="buddy-eyes" opacity={mood === 'happy' ? 0 : 1}>
              <rect className="buddy-eye" x="-15" y="-9" width="8.5" height="14" rx="4.25" fill="#1A1636" />
              <rect className="buddy-eye" x="6.5" y="-9" width="8.5" height="14" rx="4.25" fill="#1A1636" />
              <circle cx="-9" cy="-5" r="1.6" fill="#FFF" />
              <circle cx="12.5" cy="-5" r="1.6" fill="#FFF" />
            </g>
            <g opacity={mood === 'happy' ? 1 : 0} fill="none" stroke="#1A1636" strokeWidth="3.2" strokeLinecap="round">
              <path d="M -16 0 Q -11 -8 -6 0" />
              <path d="M 6 0 Q 11 -8 16 0" />
            </g>
            <ellipse cx="-21" cy="9" rx="5.5" ry="3.2" fill="#FF9AC8" opacity=".5" />
            <ellipse cx="21" cy="9" rx="5.5" ry="3.2" fill="#FF9AC8" opacity=".5" />
            <path d="M -5 11 Q 0 16 5 11" fill="none" stroke="#1A1636" strokeWidth="2.6" strokeLinecap="round" opacity={mood === 'talk' ? 0 : 1} />
            <ellipse className="buddy-mouth" cx="0" cy="13" rx="4.2" ry="3.4" fill="#1A1636" opacity={mood === 'talk' ? 1 : 0} />
          </g>
          <g transform="rotate(-18)">
            <path d="M -68 0 A 68 19 0 0 0 68 0" fill="none" stroke={`url(#r${id})`} strokeWidth="7" strokeLinecap="round" />
            <path className="buddy-sweep" d="M -68 0 A 68 19 0 0 0 68 0" fill="none" stroke="#FFF" strokeWidth="3" strokeLinecap="round" strokeDasharray="16 160" />
            <circle r="6.5" fill={moon} style={{ transition: 'fill .5s' }}>
              <animateMotion dur="3.6s" repeatCount="indefinite" path="M -68 0 A 68 19 0 0 0 68 0" />
              <animate attributeName="opacity" dur="3.6s" repeatCount="indefinite" values="0;1;1;0" keyTimes="0;.12;.88;1" />
            </circle>
          </g>
        </g>
      </g>
    </svg>
  );
}
