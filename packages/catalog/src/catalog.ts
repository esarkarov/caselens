import { ApprovalCard, DraftEditor } from './components/action';
import { Badge, Heading, KeyValueList, PolicyCitation, Text } from './components/content';
import { DataTable, Metric, Timeline, WeekdayCount } from './components/data';
import { FilterBar, Form } from './components/input';
import { Card, Grid, Stack, Tabs } from './components/layout';
import type { ComponentDef } from './define';
import { defineCatalog } from './validate';

export const CATALOG_VERSION = '2026.12';

export const COMPONENTS: readonly ComponentDef[] = Object.freeze([
  Stack,
  Grid,
  Card,
  Tabs,
  Heading,
  Text,
  Badge,
  KeyValueList,
  PolicyCitation,
  DataTable,
  Timeline,
  Metric,
  Form,
  FilterBar,
  ApprovalCard,
  DraftEditor,
  WeekdayCount,
]);

export const catalog = defineCatalog(CATALOG_VERSION, COMPONENTS);

export {
  ApprovalCard,
  Badge,
  Card,
  DataTable,
  DraftEditor,
  FilterBar,
  Form,
  Grid,
  Heading,
  KeyValueList,
  Metric,
  PolicyCitation,
  Stack,
  Tabs,
  Text,
  Timeline,
  WeekdayCount,
};
