# zeitleisten-flowcharts

Deterministic timelines (Gantt, event list) and linear flowcharts as SVG, for the Claude chat Visualizer. Claude passes only data; layout happens in `tf.js`.

```html
<div id="tf"></div>
<script src="https://cdn.jsdelivr.net/gh/coyote-hh/zeitleisten-flowcharts@658c1b4/tf.js"></script>
<script>TF.render('#tf', {"type":"events","items":[{"when":"2005","label":"Erstflug"}]})</script>
```

Spec types: `flowchart`, `gantt`, `events`. Pass an array to render several charts in one widget.
