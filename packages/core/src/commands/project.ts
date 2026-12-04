import type { Command } from '../history/command';
import type { MediaRef, PagingSettings, Project } from '../model/schema';

export function setPagingSettings(p: Partial<PagingSettings>): Command {
  return {
    type: 'setPagingSettings',
    label: 'Change paging',
    recipe: (d) => {
      Object.assign(d.paging, p);
    },
  };
}

export function setMeta(m: Partial<Project['meta']>): Command {
  return {
    type: 'setMeta',
    label: 'Edit song info',
    recipe: (d) => {
      Object.assign(d.meta, m);
    },
  };
}

export function setAudio(audio: Project['audio']): Command {
  return {
    type: 'setAudio',
    label: 'Change audio',
    recipe: (d) => {
      d.audio = audio;
    },
  };
}

const STEM_NAMES = { vocals: 'vocal stem', instrumental: 'instrumental' } as const;

/** Sets or removes a stem; unlike setAudio it leaves the other audio untouched. */
export function setStem(kind: 'vocals' | 'instrumental', media: MediaRef | null): Command {
  return {
    type: 'setStem',
    label: `${media ? 'Set' : 'Remove'} ${STEM_NAMES[kind]}`,
    recipe: (d) => {
      if (media) d.audio[kind] = media;
      else delete d.audio[kind];
    },
  };
}
