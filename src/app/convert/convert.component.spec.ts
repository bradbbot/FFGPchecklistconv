import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, ROUTER_OUTLET_DATA } from '@angular/router';
import { render, screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { loadFile } from '../../model/formats/test-utils';
import { ChecklistStorage } from '../../model/storage/checklist-storage';
import { NavData } from '../nav/nav-data';
import { ConvertComponent } from './convert.component';

describe('ConvertComponent', () => {
  let component: ConvertComponent;
  let fixture: ComponentFixture<ConvertComponent>;

  beforeEach(async () => {
    const navData: NavData = { routeTitle: signal(undefined), fileName: signal(undefined) };
    const view = await render(ConvertComponent, {
      providers: [provideRouter([]), { provide: ROUTER_OUTLET_DATA, useValue: signal(navData) }],
    });
    fixture = view.fixture;
    component = fixture.componentInstance;
  });

  it('offers both output formats and a file picker', () => {
    expect(screen.getByRole('heading', { name: 'Convert a checklist' })).toBeVisible();
    expect(screen.getByRole('radio', { name: 'ForeFlight' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Garmin Pilot' })).toBeVisible();
    expect(screen.getByLabelText('Checklist file')).toBeVisible();
    expect(screen.getByRole('link', { name: 'New checklist' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the editor' })).toBeVisible();
    expect(screen.getByText('I am in no way affiliated with Garmin or ForeFlight.')).toBeVisible();
    expect(screen.getByText(/serious injury or death/)).toBeVisible();
  });

  it('summarizes a ForeFlight checklist for Garmin Pilot', async () => {
    const user = userEvent.setup();
    const file = await loadFile('/src/model/formats/test-foreflight.fmd', 'test-foreflight.fmd');

    await user.upload(screen.getByLabelText('Checklist file'), file);

    await expect(screen.findByRole('heading', { name: 'test-foreflight.fmd' })).resolves.toBeVisible();
    expect(screen.getByRole('radio', { name: 'Garmin Pilot' })).toBeChecked();
    expect(screen.getByText('Ready for Garmin Pilot .gplt')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download Garmin Pilot .gplt' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Review in the editor' })).toBeVisible();
  });

  it('reports a file that is not a real Garmin Pilot checklist', async () => {
    const user = userEvent.setup();
    const input = screen.getByLabelText('Checklist file');

    await user.upload(input, new File(['hello'], 'notes.gplt', { type: 'application/octet-stream' }));

    await expect(screen.findByRole('alert')).resolves.toBeVisible();
  });

  it('rejects a file that is not a checklist', async () => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    dropZone().dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));

    await expect(screen.findByRole('alert')).resolves.toHaveTextContent('Use a .gplt or .fmd file.');
  });

  it('switches the output after a file is loaded', async () => {
    const user = userEvent.setup();
    await uploadForeFlight();

    await user.click(screen.getByRole('radio', { name: 'ForeFlight' }));

    expect(screen.getByText('Ready for ForeFlight .fmd')).toBeVisible();
  });

  it('selects ForeFlight when a Garmin Pilot file is dropped', async () => {
    const file = await loadFile('/src/model/formats/test-garmin-pilot.gplt', 'test-garmin-pilot.gplt');
    const zone = dropZone();
    const transfer = new DataTransfer();
    transfer.items.add(file);

    zone.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(component.dragOver()).toBe(true);

    zone.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(component.dragOver()).toBe(false);

    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));

    await expect(screen.findByRole('heading', { name: 'test-garmin-pilot.gplt' })).resolves.toBeVisible();
    expect(screen.getByRole('radio', { name: 'ForeFlight' })).toBeChecked();
    expect(screen.getByText('Ready for ForeFlight .fmd')).toBeVisible();
  });

  it('ignores a drop that has no file', () => {
    dropZone().dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true }));

    expect(screen.getByText('No file chosen')).toBeVisible();
  });

  it('ignores a change event that is not from the file input', () => {
    component.onFileInput(new Event('change'));

    expect(screen.getByText('No file chosen')).toBeVisible();
  });

  it('opens the converted checklist in the editor', async () => {
    const user = userEvent.setup();
    await uploadForeFlight();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    await user.click(screen.getByRole('button', { name: 'Review in the editor' }));

    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalled();
    });
    const fragment = navigate.mock.calls[0]?.[1]?.fragment;

    expect(navigate.mock.calls[0]?.[0]).toEqual(['/checklists']);
    expect(fragment).toBeTypeOf('string');
    expect(fragment).not.toBe('');
  });

  it('reports an editor that cannot be opened', async () => {
    const user = userEvent.setup();
    await uploadForeFlight();
    vi.spyOn(TestBed.inject(ChecklistStorage), 'saveChecklistFile').mockRejectedValue(new Error('Storage is full.'));

    await user.click(screen.getByRole('button', { name: 'Review in the editor' }));

    await expect(screen.findByRole('alert')).resolves.toHaveTextContent('Storage is full.');
    expect(screen.getByRole('button', { name: 'Review in the editor' })).toBeEnabled();
  });

  it('reports an editor failure that is not an Error', async () => {
    const user = userEvent.setup();
    await uploadForeFlight();
    vi.spyOn(TestBed.inject(ChecklistStorage), 'saveChecklistFile').mockRejectedValue('full');

    await user.click(screen.getByRole('button', { name: 'Review in the editor' }));

    await expect(screen.findByRole('alert')).resolves.toHaveTextContent('Could not open the editor.');
  });

  it('does nothing when download or review is used before a file is loaded', async () => {
    await component.download();
    await component.review();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('No file chosen')).toBeVisible();
  });
});

function dropZone(): HTMLElement {
  return screen.getByText('Drop a checklist here');
}

async function uploadForeFlight(): Promise<void> {
  const user = userEvent.setup();
  const file = await loadFile('/src/model/formats/test-foreflight.fmd', 'test-foreflight.fmd');
  await user.upload(screen.getByLabelText('Checklist file'), file);

  await expect(screen.findByRole('heading', { name: 'test-foreflight.fmd' })).resolves.toBeVisible();
}
