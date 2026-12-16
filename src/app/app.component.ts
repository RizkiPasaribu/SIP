import { Component } from '@angular/core';

import { DialerComponent } from './components/dialer/dialer.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [DialerComponent],
  template: '<app-dialer />',
})
export class AppComponent {}
