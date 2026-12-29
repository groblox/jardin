// The Beds page: pick a bed, a day and a crop, and plan it square by square.
import { Suspense, lazy, useEffect, useMemo } from 'react';
import type { Bed } from '../../../core/model/types.ts';
import { PLANT_BY_ID } from '../../../core/crops/plants.ts';
import { newBed } from '../../../core/gardenfile/defaults.ts';
import { bedSummary, goodCompany, warningLines } from '../../../core/planning/bed.ts';
import { cellsOf } from '../../../core/planning/occupancy.ts';
import { bedTiles, cropsInSquare, seasonPlantings } from '../../../core/planning/place.ts';
import { fmtDate } from '../../../core/shared/util.ts';
import { Status } from '../../components/Field.tsx';
import { Icon } from '../../components/Icon.tsx';
import { ActionMenu, BottomSheet } from '../../components/Overlay.tsx';
import { EmptyState, PageHeader, SeasonPicker } from '../../components/Page.tsx';
import { useGarden } from '../../state/garden.tsx';
import { click, isNarrow } from '../../touch.ts';
import { BedDock } from './BedDock.tsx';
import { BedGrid } from './BedGrid.tsx';
import { BedPanel } from './BedPanel.tsx';
import { BedSeasonStrip } from './BedSeasonStrip.tsx';
import { BedTabs, useAddBed } from './BedTabs.tsx';
import { sqName } from './beds.ts';
import { ChecksCard } from './ChecksCard.tsx';
import { DateScrubber } from './DateScrubber.tsx';
import { GridHint } from './GridHint.tsx';
import { GridKey } from './GridKey.tsx';
import { Palette, usePalette } from './Palette.tsx';
import { PlantMenu } from './PlantMenu.tsx';
import { SquarePanel } from './SquarePanel.tsx';
import { useBedEditor, type BedEditor } from './useBedEditor.ts';
import { useBedShade } from './useBedShade.ts';

// Loaded when Auto-fill is opened.
const AutofillDialog = lazy(() => import('../Autofill.tsx').then((m) => ({ default: m.AutofillDialog })));

export function BedsView() {
  const { garden, selectedBedId } = useGarden();
  const bed = garden.beds.find((b) => b.id === selectedBedId) ?? garden.beds[0];
  return bed ? <BedPage bed={bed} /> : <NoBeds />;
}

function NoBeds() {
  const { update, setSelectedBedId, openSiteStep } = useGarden();
  const addFirst = () => {
    const bed = newBed({ name: 'Bed 1', widthFt: 4, lengthFt: 8 });
    update((g) => ({ ...g, beds: [bed] }));
    setSelectedBedId(bed.id);
  };
  return (
    <div className="view">
      <PageHeader title="Beds" />
      <EmptyState icon="beds" title="Plan your first bed"
        actions={<>
          <button className="primary with-icon" onClick={() => openSiteStep('beds')}><Icon name="sun" size={16} /> Find a sunny spot on the map</button>
          <button onClick={addFirst}>Add a 4 × 8 ft bed</button>
        </>}>
        <p>Each bed is a square-foot grid. Pick a crop, {click} the squares it should fill, and Jardin schedules sowing, transplanting and harvest from your frost dates and the bed’s sun.</p>
        <p className="small">Placing the bed on the map first means Jardin knows how many hours of sun it gets and can warn you when a crop needs more.</p>
      </EmptyState>
    </div>
  );
}

/** On a phone the square's panel covers the lower half of the screen: keep the tapped square in view above it. */
function useSquareInView(sel: BedEditor['sel']) {
  useEffect(() => {
    if (!sel || !isNarrow()) return;
    const raf = requestAnimationFrame(() => {
      const square = document.querySelector('.sfg .sq.selected')?.getBoundingClientRect();
      const sheet = document.querySelector('.inspector-sheet .bs-panel')?.getBoundingClientRect();
      if (!square || !sheet) return;
      const top = (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0) + 8;
      const bottom = sheet.top - 8;
      if (square.top >= top && square.bottom <= bottom) return;
      const target = square.height < bottom - top ? top + (bottom - top - square.height) / 2 : top;
      window.scrollBy({ top: square.top - target, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(raf);
  }, [sel?.col, sel?.row]); // eslint-disable-line react-hooks/exhaustive-deps
}

function BedPage({ bed }: { bed: Bed }) {
  const { garden: { site }, openSiteStep, todayDate } = useGarden();
  const ed = useBedEditor(bed);
  const shade = useBedShade(ed);
  const palette = usePalette();
  const addBed = useAddBed();
  const { dates, isMobile, brush, sel } = ed;
  const { season, view } = dates;
  useSquareInView(sel);

  const tiles = useMemo(() => bedTiles(bed, site, { season, view }), [bed, site, season, view]);
  const lines = useMemo(() => warningLines([...ed.warnings, ...goodCompany(bed, site, season)]), [ed.warnings, bed, site, season]);
  // Any square with one crop after another this season? Then the key explains the little count badge.
  const several = seasonPlantings(bed, season).some((p) => cellsOf(p).some(([col, row]) => cropsInSquare(bed, { col, row }, season) > 1));
  const pickSeason = (year: number) => {
    dates.pickSeason(year);
    ed.setSel(null);
  };
  const sun = bed.analysis?.sunHours;
  const strip = <BedSeasonStrip bed={bed} dates={dates} embedded={isMobile} onSelect={ed.openPlanting} />;

  return (
    <div className="view beds-view">
      <PageHeader
        title="Beds"
        sub={!isMobile ? (
          <>
            {bed.widthFt} × {bed.lengthFt} ft{sun != null ? <> · <b>{sun.toFixed(1)} h</b> sun/day</> : ' · place on Site & sun for sun hours'}
            {' · '}
            <button className="link small" onClick={() => openSiteStep('beds')}>View on sun map</button>
          </>
        ) : undefined}
        actions={isMobile ? (
          <>
            <SeasonPicker year={season} onChange={pickSeason} label="" />
            <ActionMenu label="Bed actions" items={[
              { id: 'autofill', label: 'Auto-fill bed…', onSelect: () => ed.setAutoFill(true) },
              { id: 'sunmap', label: 'View on sun map', onSelect: () => openSiteStep('beds') },
              { kind: 'divider', id: 'div-bed' },
              { id: 'newbed', label: '+ New bed', onSelect: addBed },
            ]} />
          </>
        ) : (
          <>
            <button className="small with-icon" onClick={() => ed.setAutoFill(true)} title="Pick vegetables and let Jardin (with Claude, when linked) work out how many and where"><Icon name="sparkle" size={15} /> Auto-fill</button>
            <SeasonPicker year={season} onChange={pickSeason} />
          </>
        )}
      />
      <BedTabs ed={ed} />

      <div className="beds-layout">
        {!isMobile && (
          <aside className="palette">
            <h3 className="palette-title">Plants</h3>
            <Palette ed={ed} palette={palette} />
          </aside>
        )}

        <div className="bed-main">
          <DateScrubber
            bedName={bed.name} dates={dates} today={todayDate} compact={isMobile}
            windows={brush?.kind === 'plant' ? { name: brush.plant.name, list: ed.brushWindows } : undefined}
            extra={shade.varies && <label className="row gap small"><input type="checkbox" checked={shade.wanted} onChange={(e) => shade.setWanted(e.target.checked)} /> Show shade</label>}
          />
          <Message ed={ed} />
          {!isMobile && <GridHint ed={ed} />}
          <BedGrid ed={ed} tiles={tiles} shade={shade} />
          {ed.menu && <PlantMenu ed={ed} at={ed.menu} />}
          <GridKey bed={bed} site={site} several={several} shade={shade.shown} compact={isMobile} />
          {!isMobile && strip}
          {!isMobile && lines.length > 0 && <ChecksCard season={season} lines={lines} />}
        </div>

        <aside className="side-col">
          {!isMobile && sel ? <SquarePanel ed={ed} sel={sel} /> : (
            <BedPanel key={bed.id} bed={bed} season={season} view={view} summary={bedSummary(bed, site, season, view)}
              updateBed={ed.updateBed} onCopyPlan={ed.copyPlan}
              collapsible={isMobile} checks={isMobile ? lines : undefined} seasonStrip={isMobile ? strip : undefined} />
          )}
        </aside>
      </div>

      {isMobile && !sel && !ed.pickerOpen && <BedDock ed={ed} />}
      {isMobile && (
        <BottomSheet open={ed.pickerOpen} onClose={() => ed.setPickerOpen(false)} title="Plant a crop" className="picker-sheet">
          <div className="picker-body"><Palette ed={ed} palette={palette} /></div>
        </BottomSheet>
      )}
      {isMobile && (
        <BottomSheet open={!!sel} onClose={ed.closeSquare} title={squareTitle(ed)} className="inspector-sheet">
          {sel && <SquarePanel ed={ed} sel={sel} inSheet />}
        </BottomSheet>
      )}
      {ed.autoFill && (
        <Suspense fallback={null}>
          <AutofillDialog season={season} bedId={bed.id} onClose={() => ed.setAutoFill(false)} />
        </Suspense>
      )}
    </div>
  );
}

function squareTitle({ sel, bed }: BedEditor) {
  if (!sel) return '';
  const pl = bed.plantings.find((p) => p.id === sel.plantingId);
  return `Square ${sqName(sel.col, sel.row)} · ${(pl && PLANT_BY_ID[pl.plantId]?.name) ?? 'Empty'}`;
}

/** What the last edit did, with a way back. */
function Message({ ed: { toast, setToast, dates } }: { ed: BedEditor }) {
  const { undo } = useGarden();
  if (!toast) return null;
  const { show } = toast;
  return (
    <div className="toast" role="status">
      <Status tone={toast.tone}>{toast.text}</Status>
      {show && <button className="small" onClick={() => { dates.setView(show); setToast(null); }}>Show {fmtDate(show)}</button>}
      {toast.undo && <button className="small" onClick={() => { undo(); setToast(null); }}><Icon name="undo" size={14} /> Undo</button>}
    </div>
  );
}
