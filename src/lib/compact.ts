import { MediaQuery } from 'svelte/reactivity'

/** Cửa sổ đủ rộng để thu trang đọc lại thành một cuốn sách. Trên điện thoại thì cả màn hình đã là trang sách. */
export const roomy = new MediaQuery('(min-width: 48rem) and (min-height: 30rem)')
