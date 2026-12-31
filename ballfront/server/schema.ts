import { z } from 'zod'
import { buildings, kinds, land, skills, techs } from '../src/contract'
import { regions, registry } from '../src/atlas'
const id = z.int().positive()
export const name = z
  .string()
  .trim()
  .min(1)
  .max(28)
  .regex(/^[\p{Letter}\p{Number} ._'-]+$/u)
const region = z
  .int()
  .min(0)
  .max(regions.length - 1)
const ids = z
  .array(id)
  .min(1)
  .max(250)
  .refine((a) => new Set(a).size === a.length)
const target = z.enum(registry.map((n) => n.id))
const obj = z.strictObject
export const action = z.discriminatedUnion('type', [
  obj({ type: z.literal('history'), id: z.int().min(0), accept: z.boolean() }),
  obj({ type: z.literal('tutorial'), action: z.enum(['select', 'all']), ids }),
  obj({ type: z.literal('squad'), ids, name: name.transform(filter), rename: id.optional() }),
  obj({ type: z.literal('squadSkill'), id, skill: z.enum(skills), spent: z.int().min(0).max(8) }),
  obj({ type: z.literal('disband'), id }),
  obj({ type: z.literal('split'), id, percent: z.union([z.literal(25), z.literal(50), z.literal(75)]) }),
  obj({ type: z.literal('embark'), id, region }),
  obj({
    type: z.literal('balls'),
    ids: z
      .array(id)
      .min(1)
      .max(250)
      .refine((a) => new Set(a).size === a.length),
    members: ids.optional(),
    squad: id.optional(),
    merge: z.boolean().optional(),
    order: z.enum(['move', 'attack', 'advance', 'stop', 'defend', 'retreat', 'guard']),
    region: region.optional(),
    border: target.optional(),
  }),
  obj({ type: z.literal('build'), region, building: z.enum(buildings) }),
  obj({ type: z.literal('autoRecruit'), region, kind: z.enum(land), qty: z.int().min(0).max(10) }),
  obj({ type: z.literal('produce'), region, kind: z.enum(kinds), qty: z.int().min(1).max(10) }),
  obj({ type: z.literal('research'), tech: z.enum(techs) }),
  obj({
    type: z.literal('diplomacy'),
    target,
    action: z.enum([
      'alliance',
      'nap',
      'access',
      'peace',
      'demand',
      'justify',
      'war',
      'leave',
      'breakNap',
      'revokeAccess',
      'money',
      'join',
      'surrender',
    ]),
    amount: z.int().min(1).max(1000000).optional(),
    region: region.optional(),
  }),
  obj({ type: z.literal('respond'), id, accept: z.boolean() }),
  obj({
    type: z.literal('settle'),
    target,
    deal: z.enum(['annex', 'puppet', 'peace', 'take', 'release']),
    regions: z.array(region).max(3000).optional(),
  }),
  obj({
    type: z.literal('sortie'),
    ids,
    region,
    mission: z.enum(['patrol', 'escort', 'bomb', 'factory', 'airfield']),
  }),
  obj({ type: z.literal('autoAir'), enabled: z.boolean() }),
  obj({ type: z.literal('fleet'), ids }),
  obj({ type: z.literal('sail'), ids, region }),
])
export const admission = obj({
  country: target,
  code: z
    .string()
    .regex(/^[0-9A-F]{6}$/)
    .optional(),
  password: z.string().max(48).optional(),
  create: obj({
    name,
    difficulty: z.enum(['normal', 'easy', 'hard']),
    private: z.boolean(),
    training: z.boolean().optional(),
    scenario: z.literal('barbarossa').optional(),
  }).optional(),
})
export const message = obj({ channel: z.enum(['all', 'ally']), text: z.string().trim().min(1).max(180) })
export function filter(text: string) {
  return text
    .normalize('NFKC')
    .replace(/[\p{Control}\p{Format}]/gu, ' ')
    .replace(
      /https?:\S+|www\.\S+|\b(fuck\w*|shit|bitch|idiot|stupid|amk|aq|orospu\w*|siktir\w*|piç|salak|aptal)\b/giu,
      '•••',
    )
}
