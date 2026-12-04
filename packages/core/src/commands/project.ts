import type { Command } from '../history/command';
import type { PagingSettings, Project } from '../model/schema';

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
