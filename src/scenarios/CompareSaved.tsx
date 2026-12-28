import { useLayoutEffect, useMemo, useState } from 'react'
import { ruleLabels } from './rules'
import { count, marks } from '../analysis/metrics'
import { Modal, errorText, useDesk } from '../ui/common'
import { paperSummary, summaryCSV, type SummaryLine } from './calculations'
import { DownloadCSV } from './Impact'

type Table = { rows: SummaryLine[]; warnings: string[]; done: number }

export function CompareSaved({ close }: { close: () => void }) {
  const { project, results } = useDesk()
  const [choice, setId] = useState(results[0]?.paper.id ?? project.preset.papers[0].id)
  const preset = project.preset
  const paper = preset.papers.find((p) => p.id === choice) ?? preset.papers[0]
  const id = paper.id
  const allRules = useMemo(() => [...preset.awards, ...preset.rounds], [preset])
  const labels = ruleLabels(allRules)
  const rules = useMemo(
    () => allRules.filter((r) => !r.paperIds.length || r.paperIds.includes(id)),
    [allRules, id]
  )
  const [table, setTable] = useState<Table>({ rows: [], warnings: [], done: 0 })
  const number = project.scenarios?.length ?? 0
  useLayoutEffect(() => {
    const scenarios = project.scenarios ?? []
    const output: Table = {
      rows: [paperSummary(project, results, rules, id)],
      warnings: [],
      done: 0,
    }
    setTable({ ...output })
    // Keep at most one extra ranked cohort in memory and yield between
    // scenarios so a large competition can still be filtered or closed.
    let timer: number
    function next() {
      const s = scenarios[output.done]
      if (!s) return
      try {
        output.rows = [...output.rows, paperSummary(project, results, rules, id, s)]
      } catch (error) {
        output.warnings = [...output.warnings, s.name + ' · ' + errorText(error)]
      }
      output.done++
      setTable({ ...output })
      if (output.done < scenarios.length) timer = window.setTimeout(next, 8)
    }
    timer = window.setTimeout(next, 8)
    return () => window.clearTimeout(timer)
  }, [project, results, rules, id])
  const done = table.done === number
  return (
    <Modal
      title="Compare saved scenarios"
      onClose={close}
      width={1080}
      actions={
        <>
          <DownloadCSV
            name={paper.code}
            label="scenario comparison"
            rows={done ? table.rows.length : 0}
            make={() => summaryCSV(paper.code, rules, table.rows, allRules)}
          />
          <button className="btn" onClick={close}>
            Close
          </button>
        </>
      }
    >
      <section className="stack sc2-comparison">
        <div className="sc2-controls wrap">
          <select
            className="input compact"
            aria-label="Comparison paper"
            value={id}
            onChange={(e) => setId(e.target.value)}
          >
            {preset.papers.map((p) => (
              <option value={p.id} key={p.id}>
                {p.code} · {p.title}
              </option>
            ))}
          </select>
          <small className="grow">
            Each row uses today’s scored scripts on this paper. Rank changes compare with the current results.
          </small>
          <small role="status">
            {done
              ? count(table.rows[0]?.scripts ?? 0) + ' scored scripts'
              : 'Comparing ' + table.done + ' of ' + number + '…'}
          </small>
        </div>
        <div className="sc2-scroll">
          <table aria-label="Scenario comparison">
            <thead>
              <tr>
                <th scope="col">Scenario</th>
                <th scope="col">Mean</th>
                <th scope="col">Maximum</th>
                <th scope="col">Ranks changed</th>
                <th scope="col">Scores up</th>
                <th scope="col">Scores down</th>
                {rules.map((r) => (
                  <th scope="col" key={r.id}>
                    {labels(r)}
                    <small>{preset.awards.includes(r) ? 'Certificate' : 'Invitation'}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row, i) => (
                <tr key={i}>
                  <th scope="row">
                    {row.name}
                    {row.unresolved > 0 && <small className="gold">Tie review needed</small>}
                  </th>
                  <td>{row.mean == null ? '—' : marks(row.mean)}</td>
                  <td>{row.max == null ? '—' : marks(row.max)}</td>
                  <td>{count(row.up + row.down)}</td>
                  <td>{count(row.higher)}</td>
                  <td>{count(row.lower)}</td>
                  {row.totals.map((amount, index) => (
                    <td key={index}>{count(amount)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!!rules.length && (
          <small>
            Certificate and invitation columns count the candidates receiving each award. Several candidates
            may qualify together under the tie policy.
          </small>
        )}
        {table.warnings.length > 0 && (
          <div role="status" className="stack tight">
            <b className="gold">Omitted from the comparison and CSV</b>
            {table.warnings.map((msg, i) => (
              <small key={i}>{msg}</small>
            ))}
          </div>
        )}
      </section>
    </Modal>
  )
}
