export type MainMessage =
  | { type: 'start'; port: number; token: string; origin: string }
  | { type: 'shutdown' }
  | { type: 'storage.result'; id: number; value?: string }

export type UtilityMessage =
  | { type: 'ready'; url: string }
  | { type: 'encrypt' | 'decrypt'; id: number; value: string }
