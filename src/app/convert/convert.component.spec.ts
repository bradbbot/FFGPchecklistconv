import { signal } from '@angular/core';
import { provideRouter, ROUTER_OUTLET_DATA } from '@angular/router';
import { render, screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { loadFile } from '../../model/formats/test-utils';
import { NavData } from '../nav/nav-data';
import { ConvertComponent } from './convert.component';

describe('ConvertComponent', () => {
  beforeEach(async () => {
    const navData: NavData = { routeTitle: signal(undefined), fileName: signal(undefined) };
    await render(ConvertComponent, {
      providers: [provideRouter([]), { provide: ROUTER_OUTLET_DATA, useValue: signal(navData) }],
    });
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
});
