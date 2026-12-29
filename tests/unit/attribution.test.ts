import { expect, it } from 'vitest'
import { CastBuilder, castDialogue } from '../../src/lib/reader/dialogue'
import { applyDirections } from '../../src/lib/reader/script'
import { chapterSentences } from '../../src/lib/reader/speaker'

/** Các cảnh khó, mỗi câu thoại có đáp án. `>` ngăn đáp án với đoạn văn; đoạn không có `>` là lời kể. */
const SCENES: Record<string, string> = {
  'ba người, gọi tên để chuyển lượt': `
Trong quán trọ, Lý Vân, Trần An và Tô Uyển Nhi ngồi quanh bàn.
Lý Vân > “Ngày mai lên đường.” Lý Vân nói.
Trần An > “Ta không đi.” Trần An đáp.
Tô Uyển Nhi > “Vì sao?” Tô Uyển Nhi hỏi.
Trần An > “Ta mệt.”
Tô Uyển Nhi > “Đường gần mà, sao huynh lại không?”
Lý Vân > Lý Vân thở dài: “Trần An, ngươi ở lại vậy.”
Trần An > “Được.”`,
  'hành động của người nói đứng sau, không có từ "nói"': `
Lý Vân gặp Trần An trên cầu.
Lý Vân > “Ngươi đến rồi.” Lý Vân đặt chén trà xuống.
Trần An > “Ừ.” Trần An ngồi xuống ghế.
Lý Vân > “Uống trà không?”
Trần An > “Không.” Trần An lắc đầu.`,
  'người nghe phản ứng ở đoạn kể xen giữa': `
Lý Vân nhìn Trần An.
Lý Vân > “Sư phụ mất rồi.” Lý Vân nói.
Trần An sững người.
Trần An > “Khi nào?”
Lý Vân > “Đêm qua.”
Trần An siết chặt nắm tay, nước mắt rơi xuống.
Trần An > “Ai làm?”
Lý Vân > “Ta không biết.”`,
  'cùng giới, đại từ hắn': `
Lý Vân đứng trước cửa, Trần An đứng phía sau.
Lý Vân > “Mở cửa đi.” Lý Vân nói.
Trần An > “Khóa rồi.” Trần An đáp.
Lý Vân > “Vậy phá cửa.” Hắn nói.
Trần An > “Ngươi điên à?” Trần An hỏi.
Lý Vân > “Không còn cách nào khác.”`,
  'xưng hô theo vai': `
Tiêu Phong bái kiến Lâm trưởng lão. Tiêu Phong cúi đầu, Lâm trưởng lão gật đầu.
Tiêu Phong > “Đệ tử bái kiến trưởng lão.” Tiêu Phong nói.
Lâm > “Đứng lên đi.” Lâm trưởng lão nói.
Tiêu Phong > “Đa tạ trưởng lão.”
Lâm > “Ngươi tu luyện đến đâu rồi?”
Tiêu Phong > “Bẩm trưởng lão, đã tới tầng ba.”`,
  'nhìn người khác rồi nói': `
Tô Uyển Nhi và Lý Vân đi dạo. Trần An theo sau.
Tô Uyển Nhi > Tô Uyển Nhi nhìn Lý Vân: “Huynh thấy sao?”
Lý Vân > Lý Vân quay lại nhìn Trần An rồi nói: “Hỏi hắn đi.”
Trần An > “Ta không biết.” Trần An xua tay.
Tô Uyển Nhi > “Chán các huynh quá.” Nàng bĩu môi.
Lý Vân > Lý Vân bật cười: “Đi thôi.”`,
  'một người nói liền hai đoạn có lời kể xen': `
Lý Vân ngồi cạnh Trần An.
Lý Vân > “Ta có chuyện muốn nói.” Lý Vân nói.
Hắn ngừng một lát.
Lý Vân > “Ta sắp đi xa.”
Trần An > “Đi đâu?” Trần An hỏi.
Lý Vân > “Kinh thành.”`,
  'gạch đầu dòng, hiện đại': `
Minh gặp Lan ở quán cà phê. Hôm đó Minh đến sớm, còn Lan đến muộn.
Lan > - Anh đợi lâu chưa? - Lan hỏi.
Minh > - Mới tới thôi. - Minh cười.
Lan > - Anh uống gì?
Minh > - Cà phê đen. Còn em?
Lan > - Em uống trà.
Minh > - Phục vụ, cho tôi gọi nước. - Minh vẫy tay.`,
  'xưng anh em cho biết ai nói': `
Tối đó Tuấn đưa Hương về nhà. Tuấn dừng xe, còn Hương mở cửa.
Hương > “Anh về cẩn thận nhé.” Hương nói.
Tuấn > “Em vào nhà đi.” Tuấn đáp.
Hương nhìn theo rất lâu, đến lúc Tuấn quay đầu lại.
Hương > “Em có chuyện này muốn nói với anh.”
Tuấn > “Anh nghe đây.”`,
  'người thứ ba chen vào rồi hai người cũ nói tiếp': `
Lý Vân, Trần An và Vương Bá cùng đi vào rừng.
Lý Vân > “Có tiếng động.” Lý Vân nói.
Trần An > “Ở đâu?” Trần An hỏi.
Lý Vân > “Phía sau.”
Vương Bá > “Im lặng!” Vương Bá quát khẽ.
Trần An > “Vương Bá, ông thấy gì?” Trần An hỏi.
Vương Bá > “Một con sói.”
Trần An > “Chỉ một con?”
Vương Bá > “Phải.”`,
  'tên trong câu nói không phải người nói': `
Lý Vân tới tìm Tô Uyển Nhi.
Lý Vân > “Trần An đâu?” Lý Vân hỏi.
Tô Uyển Nhi > “Trần An đi rồi.” Tô Uyển Nhi đáp.
Lý Vân > “Trần An có nói gì không?”
Tô Uyển Nhi > “Không.”
Lý Vân > “Uyển Nhi, nếu Trần An về thì báo ta.”
Tô Uyển Nhi > “Vâng.”`,
  'tiếng của ai, giọng của ai': `
Lý Vân bước vào hang tối. Trần An theo sau Lý Vân.
Trần An > “Cẩn thận!” Giọng Trần An vang lên phía sau.
Lý Vân > “Biết rồi.” Lý Vân đáp.
Trần An > “Có thấy gì không?”
Lý Vân > “Không.” Tiếng Lý Vân vọng lại.`,
  'nghe xong mới trả lời': `
Lý Vân tới gặp Trần An.
Lý Vân > “Đưa kiếm đây.” Lý Vân nói.
Trần An > “Không đưa.”
Nghe vậy, Lý Vân nổi giận.
Lý Vân > “Ngươi dám?”
Thấy Lý Vân rút đao, Trần An lùi lại.
Trần An > “Được rồi, ta đưa.”`,
  'chuyển cảnh thì không kéo người cũ sang': `
Lý Vân ngồi với Trần An.
Lý Vân > “Ngủ đi.” Lý Vân nói.
Trần An > “Ừ.” Trần An đáp.
* * *
Sáng hôm sau, Tô Uyển Nhi gặp Vương Bá ngoài chợ.
Tô Uyển Nhi > “Bán cho ta con cá.” Tô Uyển Nhi nói.
Vương Bá > “Mười đồng.”
Tô Uyển Nhi > “Đắt thế?”`,
  'gọi điện, tự xưng tên': `
Utsumi Kaoru đặt đũa xuống. Kusanagi vừa ăn xong thì điện thoại đổ chuông.
Utsumi Kaoru > “Anh nghe máy đi.” Utsumi Kaoru nói.
Kusanagi bắt máy.
Yukawa > “Yukawa đây, giờ nói chuyện được chứ?”
Kusanagi > “Tôi vừa ăn tối xong, Utsumi Kaoru cũng đang ở đây. Có chuyện gì sao?”
Yukawa > “Có chút tiến triển. Tôi vẫn chưa thể nói cụ thể cho cậu được, nhưng tôi đã xác định một người liên quan mật thiết tới vụ án.”
Kusanagi > Kusanagi nắm chặt điện thoại. “Tôi có thể coi đó là kẻ tình nghi không?”
Yukawa > Sau khoảng vài giây, Yukawa nói. “Cái đó tùy cậu.”
Kusanagi > “Ok, đó là ai?”
Yukawa > Yukawa lại im lặng một lát, đoạn nói: “Là chủ nhà trọ này.”`,
  'gọi điện, không có lời kể ở giữa': `
Kaoru đang lái xe. Kusanagi ngồi cạnh Kaoru, còn Yukawa ở lại Harigaura.
Utsumi Kaoru > “Sắp tới rồi ạ.” Kaoru nói.
Kusanagi > “Ừ.” Kusanagi đáp.
Điện thoại reo.
Yukawa > “Là tôi, Yukawa đây.”
Kusanagi > “Có chuyện gì thế, Yukawa?”
Yukawa > “Tôi cần cậu tra giúp một người.”
Kusanagi > “Kaoru đang lái xe, để tôi ghi lại.”
Yukawa > “Tên là Senba.”`,
  'cảnh sát hỏi chuyện, người thứ ba ghi chép': `
Ishigami mở cửa. Kusanagi đứng ngoài hành lang, bên cạnh là Kishitani.
Kusanagi > “Xin lỗi đã làm phiền.” Kusanagi cúi đầu.
Ishigami > “Có chuyện gì vậy?”
Kusanagi > “Chúng tôi muốn hỏi về hàng xóm của anh.”
Ishigami > “Cô Hanaoka à?” Ishigami cau mày.
Kusanagi > “Vâng. Tối mùng mười anh có ở nhà không?”
Ishigami > “Tôi ở nhà cả tối.”
Kishitani ghi chép vào sổ.
Kishitani > “Anh có nghe thấy tiếng động gì không?” Kishitani hỏi.
Ishigami > “Không.”`,
  'gọi điện, tôi là': `
Yasuko nhấc ống nghe.
Yasuko > “A lô?”
Ishigami > “Tôi là Ishigami.”
Yasuko > “Anh Ishigami, có chuyện gì thế ạ?”
Ishigami > “Cảnh sát có tới chỗ cô không?”
Yasuko > “Có, chiều nay Kusanagi vừa tới.”
Ishigami > “Cô đã trả lời thế nào?”`,
  'hành động xen giữa các lượt': `
Yukawa rót cà phê. Kusanagi ngồi phịch xuống ghế.
Kusanagi > “Mệt quá.” Kusanagi nói.
Yukawa > “Lại vụ đó à?” Yukawa không ngẩng đầu lên.
Kusanagi > “Ừ. Kaoru tìm được nhân chứng rồi.”
Yukawa > “Cô ấy giỏi đấy.”
Kusanagi thở dài.
Kusanagi > “Nhưng lời khai mâu thuẫn.”
Yukawa đặt cốc xuống bàn.
Yukawa > “Mâu thuẫn chỗ nào?”
Kusanagi > “Thời gian.”`,
  'người mới tới góp chuyện': `
Kaoru chạy tới. Kusanagi đang đợi ở cổng.
Kusanagi > “Cô đến muộn.” Kusanagi càu nhàu.
Utsumi Kaoru > “Em xin lỗi, tắc đường quá ạ.” Kaoru thở hổn hển.
Kusanagi > “Vào thôi.”
Utsumi Kaoru > “Vâng ạ.”
Khi hai người bước vào, Yukawa đã ngồi sẵn ở đó.
Yukawa > “Hai người lâu quá.” Yukawa nói.
Kusanagi > “Tại Kaoru đấy.”
Utsumi Kaoru > “Anh Kusanagi!” Kaoru phản đối.`,
  'mẹ con': `
Misato nhìn mẹ. Yasuko đang nấu cơm.
Misato > “Mẹ ơi, có người gọi cửa.” Misato nói.
Yasuko > “Ai thế con?”
Misato > “Chú Ishigami.”
Yasuko > Yasuko lau tay vào tạp dề. “Để mẹ ra.”`,
  'ba người, hỏi đích danh': `
Cả bọn dừng lại trước ngã ba. Kishitani nhìn bản đồ, Kaoru nhìn đồng hồ, Kusanagi châm thuốc.
Utsumi Kaoru > “Sắp tối rồi.” Kaoru lo lắng.
Kusanagi > “Kishitani, đi đường nào?” Kusanagi hỏi.
Kishitani > “Rẽ trái ạ.”
Kusanagi > “Cậu chắc chứ?”
Kishitani > “Chắc ạ.”
Utsumi Kaoru > “Vậy đi nhanh lên.” Kaoru giục.`,
  'vế phụ "trong lúc... thì", xưng hô cho biết người nghe': `
Narumi rót trà cho mẹ. Cô mỉm cười. Kyohei còn ngủ.
Yukawa bước vào sảnh. Anh ta nhìn quanh.
* * *
Kyohei ngồi vào bàn ăn.
Yukawa > Trong lúc Narumi đang bày thức ăn lên bàn thì Yukawa bước vào: “Chào cô.”
Narumi > “À, chào anh! Anh ngủ ngon chứ?”
Yukawa > “Ngủ thì ngủ được nhưng cũng không ngon giấc cho lắm. Hình như tôi đã uống hơi nhiều rượu.” Đúng là trông mặt Yukawa cũng ủ dột thật. Thấy Narumi đi đến rót trà cho mình, Yukawa cảm ơn, đoạn với tay lấy chén trà.
Narumi > “Hôm nay anh Yukawa cũng đi xem tàu phải không?”
Yukawa > Yukawa đáp trả câu hỏi đó bằng vẻ mặt khó hiểu. “Cô nói cũng nghĩa là thế nào? Còn ai đi nữa à?”
Giữ nguyên tư thế ngồi chính tọa, Narumi dựng thẳng lưng, ngực hơi ưỡn ra.
Narumi > “Bọn tôi cũng sẽ đi.”
Yukawa > “Bọn cô? À, ra vậy.” Yukawa gật đầu tỏ ý đã hiểu.`,
  'vế phụ có chữ "hỏi", người nói ở vế sau chữ "thì"': `
Nishiguchi gặp Yukawa ở Higashihari. Yukawa đang ngắm biển, còn Nishiguchi bước tới.
Nishiguchi > “Tên tôi là Nishiguchi.”
Yukawa gật mạnh đầu, đoạn chỉ tay vào ngực Nishiguchi.
Yukawa > “Và cậu còn là bạn học cùng cô Narumi, phải không nhỉ?”
Nishiguchi > “Vâng, đúng vậy. Cô ấy đã kể với anh về tôi à?”
Yukawa > “Theo mạch câu chuyện thôi.”
Yukawa > Nishiguchi tò mò không biết Narumi đã nói thế nào về mình. Trong lúc anh còn đang tìm từ ngữ để hỏi về chuyện đó thì Yukawa đã lên tiếng: “Nhưng cậu yên tâm đi. Cô ấy cũng không nói gì nhiều đâu.”
Nishiguchi > “À, vậy ạ.” Nishiguchi hơi thất vọng. “Hình như anh Yukawa cũng có bạn làm ở Tokyo à?”
Yukawa > “À vâng, nhờ vậy mà tôi cũng đến khổ.”`,
  'người lạ quay lại rồi mới được hỏi tên': `
Nishiguchi bước xuống bậc cầu thang. Người đàn ông khi nãy vẫn đang đứng đấy.
Nishiguchi > “Này anh.” Nishiguchi cất tiếng gọi từ đằng sau.
Nishiguchi > “Xin lỗi.” Nishiguchi gọi to hơn một chút.
Người đàn ông chậm rãi quay lại, chau mày.
Nishiguchi > “Ừ…m, anh là Yukawa… phải không?”
Yukawa > “Đúng vậy.” Sau khi nhìn chằm chằm mặt Nishiguchi, Yukawa chớp mắt như thể nhớ ra điều gì.
Nishiguchi > “Tên tôi là Nishiguchi.”`,
  'người lạ bước tới hỏi tên người đã biết': `
Narumi đứng trước cửa quán. Yukawa ngồi bên trong.
Narumi > “Có khách.” Narumi nói.
Người đàn ông bước vào.
Người đàn ông > “Anh là Yukawa phải không?”
Yukawa > “Đúng vậy.” Yukawa đáp.`,
  'thăm bệnh': `
Shingo tới bệnh viện. Ông Yamabe nằm trên giường, vợ ông là bà Fumiko ngồi bên cạnh.
Shingo > “Bác thấy trong người thế nào ạ?” Shingo hỏi.
Ông Yamabe > “Đỡ nhiều rồi.” Ông Yamabe gượng cười.
Shingo > “Bác sĩ nói bao giờ thì được về?”
Ông Yamabe > “Chắc cuối tuần.”
Fumiko > “Cuối tuần sau cơ.” Bà Fumiko chỉnh lại.`,
  'hai người trên xe': `
Narumi mở cửa xe. Yukawa ngồi vào ghế sau. Narumi nổ máy, cô nhìn vào gương.
Yukawa > “Cảm ơn cô đã đón tôi.” Yukawa nói.
Narumi > “Không có gì. Anh đi đâu?”
Yukawa > “Ra cảng.”
Narumi > “Anh Yukawa định lặn à?”
Yukawa > “Không, tôi chỉ xem thôi.”
Yukawa nhìn ra ngoài cửa sổ.
Yukawa > “Biển ở đây đẹp thật.”`,
  'Khi... thì...: rồi đối đáp không lời dẫn': `
Khi Kusanagi về tới phòng thì Kaoru đã đợi sẵn: “Có kết quả rồi ạ.”
Kusanagi > “Nói đi.”
Utsumi Kaoru > “Nạn nhân quen Senba.”
Kusanagi > “Senba nào?”
Utsumi Kaoru > “Người từng bị anh Tsukahara bắt ạ.”
Kusanagi khoanh tay suy nghĩ.
Kusanagi > “Gọi cho Yukawa đi.”`,
  'chú cháu': `
Kyohei chạy ra bờ biển. Yukawa đang ngồi trên mỏm đá.
Kyohei > “Chú làm gì thế?” Kyohei hỏi.
Yukawa > “Quan sát.”
Kyohei > “Quan sát cái gì ạ?”
Yukawa > “Sóng.” Yukawa đáp cộc lốc.
Kyohei > “Có gì hay đâu.”
Yukawa > “Cháu không thấy là vì cháu không chịu nhìn.”
Kyohei bĩu môi.
Kyohei > “Cháu ghét môn khoa học.”`,
  'vợ chồng': `
Setsuko đặt khay xuống. Shigehiro tắt ti vi.
Setsuko > “Khách đâu rồi mình?” Setsuko hỏi chồng.
Shigehiro > “Ra ngoài từ tối rồi.”
Setsuko > “Muộn thế này mà chưa về sao?”
Shigehiro > “Để tôi đi tìm.” Shigehiro chống gậy đứng dậy.
Setsuko > “Chân mình đau, đừng đi.”`,
}

const scenes = Object.entries(SCENES).map(([title, scene]) => ({
  title,
  rows: scene.trim().split('\n').map((row) => (row.includes(' > ') ? row.split(' > ') : ['', row]) as [string, string]),
}))
/** Danh sách nhân vật quét từ mọi cảnh, như khi app quét cả truyện. */
const builder = new CastBuilder()
const chapters = [...scenes, ...scenes, ...scenes].map(({ rows }) => rows.map(([, text]) => text))
chapters.forEach((paragraphs) => builder.readNames(paragraphs))
chapters.forEach((paragraphs) => builder.readDialogue(paragraphs))
const cast = builder.finish()

it.each(scenes)('$title', ({ rows }) => {
  const result = castDialogue(rows.map(([, text]) => text), cast)
  const lines = rows.flatMap(([who, text], i) => (who ? result[i]!.filter(({ speaker }) => speaker).map(({ speaker }) => [`${who}: ${text}`, `${speaker}: ${text}`]) : []))
  expect(lines.map(([, got]) => got)).toEqual(lines.map(([right]) => right))
})

// Giới hạn đã biết: tự gọi mình bằng tên trông giống hệt nhắc tới người khác. Phần này nhờ AI.
it.fails('tự gọi mình bằng tên giữa cuộc nói chuyện ba người', () => {
  const said = castDialogue(['“Vì sao?” Tô Uyển Nhi hỏi Trần An.', '“Ta mệt.”', '“Uyển Nhi đi được, sao huynh lại không?”', 'Lý Vân thở dài: “Thôi được.”'], cast)
  expect(said[2]![0]!.speaker).toBe('Tô Uyển Nhi')
})

it('kịch bản AI đã lưu ghi nhầm người thì câu dẫn "thì Yukawa đã lên tiếng:" vẫn thắng', () => {
  const text = 'Trong lúc Nishiguchi còn tìm từ ngữ để hỏi thì Yukawa đã lên tiếng: “Nhưng cậu yên tâm đi.”'
  const sentences = chapterSentences({ bookId: 'a', index: 0, title: '', html: `<p>${text}</p>` }, false, cast)
  const { start, end } = sentences.at(-1)!
  const saved = [{ start, end, speaker: 'Nishiguchi', tone: 'plain' as const, level: 2, lift: 0, pace: 0, pause: 0 }]
  expect(applyDirections(sentences, saved).at(-1)!.speaker).toBe('Yukawa')
})

it('AI trả lời trái với chính câu thoại, đổi người giữa câu hoặc bỏ sót thì được sửa lại', () => {
  const html = ['Kusanagi hỏi: “Ai đấy?”', '“Yukawa đây, giờ nói chuyện được chứ?”', '“Tôi vừa ăn xong. Utsumi Kaoru cũng đang ở đây. Có chuyện gì sao?”'].map((text) => `<p>${text}</p>`).join('')
  const sentences = chapterSentences({ bookId: 'a', index: 0, title: '', html }, false, cast)
  const wrong = (text: string, speaker: string) => {
    const { start, end } = sentences.find((sentence) => sentence.text.includes(text))!
    return { start, end, speaker, tone: 'plain' as const, level: 2, lift: 0, pace: 0, pause: 0 }
  }
  const speakers = (...directions: ReturnType<typeof wrong>[]) => applyDirections(sentences, directions).filter(({ speaker }) => speaker).map(({ speaker }) => speaker)
  const right = ['Kusanagi', 'Yukawa', 'Kusanagi', 'Kusanagi', 'Kusanagi']
  expect(speakers()).toEqual(right)
  expect(speakers(wrong('Yukawa đây', 'Utsumi Kaoru'), wrong('cũng đang', 'Utsumi Kaoru'))).toEqual(right)
  expect(speakers(wrong('vừa ăn', 'Kusanagi'), wrong('Có chuyện', 'Yukawa'), wrong('cũng đang', 'Kusanagi'))).toEqual(right)
})
