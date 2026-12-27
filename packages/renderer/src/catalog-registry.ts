import * as defs from '@caselens/catalog';

import * as action from './components/action';
import * as content from './components/content';
import * as data from './components/data';
import * as input from './components/input';
import * as layout from './components/layout';
import { WeekdayCount } from './components/weekday-count';
import { createRegistry, register } from './registry';

export const catalogRegistry = createRegistry([
  register(defs.Stack, layout.Stack),
  register(defs.Grid, layout.Grid),
  register(defs.Card, layout.Card),
  register(defs.Tabs, layout.Tabs),
  register(defs.Heading, content.Heading),
  register(defs.Text, content.Text),
  register(defs.Badge, content.Badge),
  register(defs.KeyValueList, content.KeyValueList),
  register(defs.PolicyCitation, content.PolicyCitation),
  register(defs.DataTable, data.DataTable),
  register(defs.Timeline, data.Timeline),
  register(defs.Metric, data.Metric),
  register(defs.Form, input.Form),
  register(defs.FilterBar, input.FilterBar),
  register(defs.ApprovalCard, action.ApprovalCard),
  register(defs.DraftEditor, action.DraftEditor),
  register(defs.WeekdayCount, WeekdayCount),
]);
