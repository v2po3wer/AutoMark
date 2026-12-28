import { useState } from 'react'
import { FileChartColumn } from 'lucide-react'
import { filename } from '../core/io'
import { useDesk } from '../ui/common'

export function StaffReport({ close }: { close: () => void }) {
  const { project, results, run, save } = useDesk()
  const { name, season, papers } = project.preset
  const [paperId, choose] = useState(papers.length === 1 ? papers[0].id : '')
  function download() {
    close()
    void run('Preparing staff report', async () => {
      const { staffReportPdf } = await import('./reportPdf')
      const pdf = await staffReportPdf(project, results, paperId)
      const code = papers.find((p) => p.id === paperId)?.code
      const title = [
        name.slice(0, 76 - season.length - (code?.length ?? 0)).replace(/[\ud800-\udbff]$/, ''),
        season,
        code,
      ]
        .filter(Boolean)
        .join(' ')
      return save(filename(title + (project.confirmed ? '' : ' provisional') + ' staff report.pdf'), pdf)
    })
  }
  return (
    <section
      className="stack tight"
      aria-label="Annual staff report"
      style={{ marginTop: 18, borderTop: '1px solid var(--border)', paddingTop: 18 }}
    >
      <h3 className="row gap8">
        <FileChartColumn className="accent" size={18} />
        Annual staff report
      </h3>
      <p>
        Print A4 summaries of scores, awards and question performance. Each paper includes all scored scripts
        regardless of Results filters.
      </p>
      <div className="row gap12">
        <select
          className="input grow"
          aria-label="Staff report papers"
          value={paperId}
          onChange={(e) => choose(e.target.value)}
        >
          {papers.length > 1 && <option value="">All papers</option>}
          {papers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.title}
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={download}>
          Save staff PDF
        </button>
      </div>
      <small>No pupil details or answer keys. Small groups can still reveal individual results.</small>
    </section>
  )
}
