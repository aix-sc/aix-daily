import type { AttributeKey } from '@/composables/useAuth'

export const ATTRIBUTE_ITEMS: { value: AttributeKey; title: string }[] = [
  { value: 'hs', title: '高校生' },
  { value: 'univ', title: '大学生' },
  { value: 'grad', title: '大学院生' },
  { value: 'pro', title: '社会人' },
  { value: 'researcher', title: '研究者' },
  { value: 'other', title: 'その他' },
]
