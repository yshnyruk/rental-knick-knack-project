import { describe, expect, it } from 'vitest';
import { isPersonName } from '../src/domain/checkout.js';

describe('isPersonName (BR-55)', () => {
  it('accepts names as people type them', () => {
    for (const n of ['Олена', 'Олена Коваль-Петренко', "Дар'я", 'Мар’яна', 'Інше імʼя', 'І. Франко', 'О.М. Шевченко', 'О.Коваль', 'Zoë O’Brien']) {
      expect(isPersonName(n), n).toBe(true);
    }
  });

  it('refuses anything that could be a link or a message', () => {
    for (const n of ['example.com', 'www.example.com', 't.me', 'Олена.Сайт', 'https://x', 'a@b', 'Приз 1000 грн', 'Олена\nПерейдіть', 'Олена!', 'я'.repeat(61)]) {
      expect(isPersonName(n), n).toBe(false);
    }
  });
});
