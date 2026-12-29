<script lang="ts">
  import { DISGUISES } from '../disguise.svelte'

  const WORK = [
    'Khảo sát yêu cầu', 'Lập kế hoạch chi tiết', 'Rà soát hợp đồng', 'Chuẩn bị tài liệu', 'Phân bổ ngân sách', 'Thiết kế quy trình',
    'Kiểm tra dữ liệu đầu vào', 'Cập nhật hệ thống', 'Đào tạo người dùng', 'Kiểm thử nội bộ', 'Đối chiếu công nợ', 'Nghiệm thu đợt 1',
    'Tổng hợp phản hồi', 'Xử lý tồn đọng', 'Bàn giao hồ sơ', 'Báo cáo định kỳ',
  ]
  const TEAMS = ['Kế hoạch', 'Kỹ thuật', 'Vận hành', 'Tài chính', 'Nhân sự']
  const HEAD = ['STT', 'Hạng mục', 'Bộ phận', 'Bắt đầu', 'Kết thúc', 'Kế hoạch', 'Thực tế', 'Chênh lệch', 'Ghi chú']
  const LETTERS = [...'ABCDEFGHIJKLMN']
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toLocaleDateString('vi', { day: '2-digit', month: '2-digit', year: 'numeric' })

  const rows = Array.from({ length: 48 }, (_, i) => {
    const plan = Math.max(5, 100 - i * 2)
    const actual = Math.max(0, Math.min(100, plan + ((i * 37) % 13) - 7))
    const gap = actual - plan
    return [
      String(i + 1),
      `${WORK[i % WORK.length]}${i >= WORK.length ? ` (đợt ${Math.floor(i / WORK.length) + 1})` : ''}`,
      TEAMS[(i * 3) % TEAMS.length]!, day(i * 3 - 90), day(i * 3 - 76), `${plan}%`, `${actual}%`, `${gap > 0 ? '+' : ''}${gap}%`,
      gap < -4 ? 'Cần đẩy nhanh' : actual === 100 ? 'Hoàn thành' : '',
    ]
  })
</script>

<div class="frame">
  <p class="name">{DISGUISES.office.name}</p>
  <p class="menu"><span>Tệp</span><span>Chỉnh sửa</span><span>Xem</span><span>Chèn</span><span>Định dạng</span><span>Dữ liệu</span><span>Trợ giúp</span></p>
  <p class="formula"><span>G8</span><i>fx</i><span>=SUM(G2:G7)/6</span></p>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="grid-area" tabindex="0">
    <table>
      <thead><tr><th></th>{#each LETTERS as letter (letter)}<th>{letter}</th>{/each}</tr></thead>
      <tbody>
        {#each [HEAD, ...rows] as row, i (i)}
          <tr class={{ head: i === 0 }}>
            <th>{i + 1}</th>
            {#each LETTERS as letter, c (letter)}
              <td class={{ number: c === 0 || (c > 4 && c < 8), late: i > 0 && c === 7 && row[c]?.startsWith('-'), picked: i === 7 && c === 6 }}>{row[c] ?? ''}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="tabs"><span class="on">Tổng hợp</span><span>Chi tiết</span><span>Nhân sự</span></p>
</div>

<style>
  .frame {
    display: grid;
    grid-template-rows: auto auto auto 1fr auto;
    height: 100%;
    background: #fff;
    color: #26292e;
    color-scheme: light;
    font: 13px/1.35 'Segoe UI', Roboto, Arial, sans-serif;
    padding-top: env(safe-area-inset-top);
  }
  p {
    display: flex;
    align-items: center;
    padding: 0 12px;
    background: #f5f6f8;
    white-space: nowrap;
    overflow: hidden;
  }
  .name {
    height: 34px;
    font-size: 15px;
    font-weight: 600;
  }
  .menu {
    gap: 18px;
    height: 30px;
    border-bottom: 1px solid #d5d8dd;
  }
  .formula {
    gap: 12px;
    height: 28px;
    background: #fff;
    border-bottom: 1px solid #d5d8dd;
  }
  .formula i {
    color: #6b7280;
  }
  .grid-area {
    overflow: auto;
    outline: none;
  }
  table {
    border-collapse: separate;
    border-spacing: 0;
  }
  th,
  td {
    height: 23px;
    min-width: 84px;
    padding: 0 6px;
    border: solid #dfe2e6;
    border-width: 0 1px 1px 0;
    white-space: nowrap;
  }
  th {
    position: sticky;
    z-index: 1;
    background: #f5f6f8;
    color: #555c66;
    font-weight: 400;
    text-align: center;
  }
  thead th {
    top: 0;
  }
  tbody th {
    left: 0;
    min-width: 40px;
  }
  thead th:first-child {
    left: 0;
    z-index: 2;
    min-width: 40px;
  }
  .head td {
    background: #e6ecf5;
    font-weight: 600;
  }
  .number {
    text-align: right;
  }
  .late {
    color: #b3261e;
  }
  .picked {
    outline: 2px solid #2b5fab;
    outline-offset: -2px;
  }
  .tabs {
    height: 30px;
    padding-bottom: env(safe-area-inset-bottom);
    border-top: 1px solid #d5d8dd;
    box-sizing: content-box;
  }
  .tabs span {
    padding: 0 14px;
    line-height: 30px;
  }
  .tabs .on {
    background: #fff;
    font-weight: 600;
    box-shadow: inset 0 -2px #2b5fab;
  }
</style>
