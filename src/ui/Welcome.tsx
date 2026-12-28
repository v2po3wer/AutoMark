import { fixedRound } from '../data/follow'
import { RecentProjects } from '../workspace/RecentProjects'
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  FileInput,
  FolderOpen,
  HardDrive,
  ListChecks,
  Milestone,
  Plus,
  ScanLine,
} from 'lucide-react'
import { Brand } from './common'
import { PaperArt } from './Illustration'
import { Legacy } from '../library/Legacy'
import { edition } from '../data/edition'
import type { Recent } from '../core/library'
import type { Rollover } from '../library/rollover'

export type EntryAction =
  'default' | 'guided' | 'custom' | 'preset' | 'project' | 'sample' | 'rounds' | 'help'
export function Welcome({
  recent,
  reuse,
  choose,
  open,
  forget,
  migrate,
  recover,
}: {
  recent: Recent[]
  reuse: (id: string, name: string, options?: Rollover) => void
  choose: (a: EntryAction) => void
  open: (id: string) => void
  forget: (id: string) => void
  migrate: (id: string) => void
  recover: (id: string) => void
}) {
  return (
    <div className="welcome">
      <header className="welcome-top">
        <div>
          <div className="row gap12">
            <Brand />
            <span className="edition-number">2.2</span>
          </div>
          <div className="row gap12">
            <span className="save-label">
              <HardDrive size={15} /> On this device
            </span>
            <Legacy migrate={migrate} chooseFile={() => choose('project')} />
            <button className="btn quiet" onClick={() => choose('help')}>
              <BookOpen /> Quick guide
            </button>
          </div>
        </div>
      </header>
      <main>
        <div className="welcome-title">
          <div>
            <h1>Your projects</h1>
            <p>Start a competition or pick up where you left off.</p>
          </div>
          <button className="btn large" onClick={() => choose('project')}>
            <FolderOpen /> Open project
          </button>
        </div>
        <div className="start-grid">
          <section className="hero">
            <PaperArt />
            <div className="hero-copy">
              <span className="kicker">
                <span />
                {edition.kicker}
              </span>
              <h2>{edition.heading}</h2>
              <p>{edition.description}</p>
              <button className="btn light large" onClick={() => choose('default')}>
                {edition.action} <ArrowRight />
              </button>
            </div>
          </section>
          <div className="create-box card">
            <button onClick={() => choose('guided')}>
              <span className="glyph">
                <ListChecks />
              </span>
              <div>
                <b>Setup assistant</b>
                <small>Plan a new event step by step</small>
              </div>
              <ChevronRight />
            </button>
            <button onClick={() => choose('custom')}>
              <span className="glyph blue">
                <Plus />
              </span>
              <div>
                <b>{edition.blank}</b>
                <small>Go straight to papers and keys</small>
              </div>
              <ChevronRight />
            </button>
            <button onClick={() => choose('preset')}>
              <span className="glyph gold">
                <FileInput />
              </span>
              <div>
                <b>Import preset</b>
                <small>Use a saved competition template</small>
              </div>
              <ChevronRight />
            </button>
          </div>
        </div>
        {recent.length > 0 && (
          <RecentProjects
            recent={recent}
            open={open}
            forget={forget}
            reuse={reuse}
            recover={recover}
            example={edition.sample}
          />
        )}
        <div className="group-heading learn-heading">
          <h2>Try a worked example</h2>
          <span>Fictional data</span>
        </div>
        <div className="tutorial-pair">
          <button className="practice-entry" onClick={() => choose('sample')}>
            <span className="glyph yellow">
              <ScanLine />
            </span>
            <span className="grow">
              <b>{edition.sampleTitle}</b>
              <small>{edition.sampleDescription}</small>
              <span className="inline-action">
                {edition.sampleAction}
                <ArrowRight size={15} />
              </span>
            </span>
          </button>
          <button className="round-entry" onClick={() => choose('rounds')}>
            <span className="glyph">
              <Milestone />
            </span>
            <span className="grow">
              <b>
                {fixedRound
                  ? 'Practise marking ' + fixedRound.title
                  : 'Track candidates through three rounds'}
              </b>
              <small>
                {fixedRound
                  ? 'Enter the last proof mark, check totals out of 60 and compare the two rounds.'
                  : 'Follow 12 entrants from a mixed opening paper to a written final. Enter the last mark and compare progress.'}
              </small>
              <span className="inline-action">
                Explore follow-on rounds
                <ArrowRight size={15} />
              </span>
            </span>
          </button>
        </div>
        <footer>
          <span>
            {edition.brand} &nbsp;·&nbsp; {window.desktop?.version || '2.2.0'}
          </span>
          <span>{edition.title}</span>
        </footer>
      </main>
    </div>
  )
}
