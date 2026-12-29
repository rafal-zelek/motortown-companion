{{- if .Values.enabled }}
{{- range $image := list .Values.marketImage .Values.webImage }}
{{- if not (regexMatch "^[^[:space:]@]+@sha256:[a-f0-9]{64}$" $image) }}{{ fail "both component images must use immutable sha256 digests" }}{{ end }}
{{- end }}
{{- $name := .Release.Name }}
{{- $sources := .Values.sources }}
{{- $upstreams := list $sources.official }}
{{- if .Values.cargo }}{{ $upstreams = append $upstreams $sources.cargo }}{{ end }}
{{- range $service := $upstreams }}
{{- if or (empty $service.labels) (empty $service.service) (empty $sources.namespace) }}{{ fail "source namespace, service name and pod labels are required" }}{{ end }}
{{- end }}
{{- if empty .Values.lanCIDRs }}{{ fail "set lanCIDRs to the authorized LAN source ranges" }}{{ end }}
{{- $port := int .Values.lanPort }}
{{- if or (lt $port 1024) (gt $port 65535) }}{{ fail "choose a free LAN port between 1024 and 65535" }}{{ end }}
{{- $claim := printf "%s-history" .Release.Name }}
{{- $id := required "set the stable public server ID" .Values.serverId }}
{{- range $role := list "web" "market" }}
{{- $market := eq $role "market" }}
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ $name }}-{{ $role }}
spec:
  replicas: {{ ternary 0 1 (and $market (not $.Values.writer)) }}
  strategy: {type: Recreate}
  selector:
    matchLabels: {app: {{ $name }}-{{ $role }}}
  template:
    metadata:
      labels: {app: {{ $name }}-{{ $role }}}
    spec:
      automountServiceAccountToken: false
      enableServiceLinks: false
      {{- with $.Values.imagePullSecrets }}
      imagePullSecrets: {{ . | toJson }}
      {{- end }}
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        runAsGroup: 1000
        fsGroup: 1000
        fsGroupChangePolicy: OnRootMismatch
        seccompProfile: {type: RuntimeDefault}
      containers:
        - name: {{ $role }}
          image: {{ ternary $.Values.marketImage $.Values.webImage $market | quote }}
          ports: [{name: http, containerPort: {{ ternary 33342 8080 $market }}}]
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: {drop: ["ALL"]}
          resources:
            requests: {cpu: 25m, memory: 64Mi}
            limits: {cpu: "1", memory: 512Mi}
          readinessProbe:
            httpGet:
              path: {{ ternary "/api/market/status" "/index.html" $market }}
              port: http
          volumeMounts:
            - {name: tmp, mountPath: /tmp}
            {{- if $market }}
            - {name: history, mountPath: /history}
          env:
            - {name: MARKET_ALLOWED_ORIGINS, value: {{ join "," $.Values.allowedOrigins | quote }}}
            - {name: MARKET_HOST, value: "0.0.0.0"}
            - {name: MOTORTOWN_SERVER_ID, value: {{ $id | quote }}}
            - {name: MOTORTOWN_HISTORY_DB, value: /history/market.sqlite}
            - {name: MOTORTOWN_API_URL, value: {{ printf "http://%s.%s.svc.cluster.local:8080" $sources.official.service $sources.namespace | quote }}}
            - name: MOTORTOWN_API_KEY
              valueFrom:
                secretKeyRef: {name: {{ $.Values.apiKeySecret | quote }}, key: api-key}
            {{- if $.Values.cargo }}
            - {name: MOTORTOWN_PRODUCTION_URL, value: {{ printf "http://%s.%s.svc.cluster.local:8000/cargo/production" $sources.cargo.service $sources.namespace | quote }}}
            {{- end }}
            {{- else }}
            - {name: routes, mountPath: /etc/nginx/conf.d, readOnly: true}
            {{- end }}
      volumes:
        - {name: tmp, emptyDir: {}}
        {{- if $market }}
        - name: history
          persistentVolumeClaim: {claimName: {{ $claim | quote }}}
        {{- else }}
        - name: routes
          configMap: {name: {{ $name }}-routes}
        {{- end }}
---
apiVersion: v1
kind: Service
metadata:
  name: {{ $name }}-{{ $role }}
spec:
  type: {{ ternary "ClusterIP" "LoadBalancer" $market }}
  {{- if not $market }}
  externalTrafficPolicy: Local
  allocateLoadBalancerNodePorts: false
  loadBalancerSourceRanges: {{ $.Values.lanCIDRs | toJson }}
  {{- end }}
  selector: {app: {{ $name }}-{{ $role }}}
  ports: [{name: http, port: {{ ternary 80 $port $market }}, targetPort: http}]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ $name }}-{{ $role }}
spec:
  podSelector:
    matchLabels: {app: {{ $name }}-{{ $role }}}
  policyTypes: [Ingress, Egress]
  ingress:
    - from:
        {{- if $market }}
        - podSelector: {matchLabels: {app: {{ $name }}-web}}
        {{- else }}
        {{- range $range := $.Values.lanCIDRs }}
        - ipBlock: {cidr: {{ $range | quote }}}
        {{- end }}
        {{- end }}
      ports: [{protocol: TCP, port: {{ ternary 33342 8080 $market }}}]
  {{- if $market }}
  egress:
    - to:
        - namespaceSelector:
            matchLabels: {kubernetes.io/metadata.name: kube-system}
          podSelector:
            matchLabels: {k8s-app: kube-dns}
      ports: [{protocol: UDP, port: 53}, {protocol: TCP, port: 53}]
    - to:
        - namespaceSelector:
            matchLabels: {kubernetes.io/metadata.name: {{ $sources.namespace | quote }}}
          podSelector:
            matchLabels: {{ $sources.official.labels | toJson }}
      ports: [{protocol: TCP, port: 8080}]
    {{- if $.Values.cargo }}
    - to:
        - namespaceSelector:
            matchLabels: {kubernetes.io/metadata.name: {{ $sources.namespace | quote }}}
          podSelector:
            matchLabels: {{ $sources.cargo.labels | toJson }}
      ports: [{protocol: TCP, port: 8000}]
    {{- end }}
  {{- else }}
  egress:
    - to:
        - podSelector: {matchLabels: {app: {{ $name }}-market}}
      ports: [{protocol: TCP, port: 33342}]
    - to:
        - namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: kube-system}}
          podSelector: {matchLabels: {k8s-app: kube-dns}}
      ports: [{protocol: TCP, port: 53}, {protocol: UDP, port: 53}]
  {{- end }}
{{- end }}
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ $name }}-routes
data:
  default.conf: |
    server {
        listen 8080;
        root /srv/companion;
        index index.html;
        location ~ ^/api/market/(status|dedicated|regions|drivers|history)$ {
            proxy_pass http://{{ $name }}-market;
        }
        location ~ ^/(api|cargo|backend|admin)(/|$) { return 404; }
        location / { try_files $uri $uri/ =404; }
    }
{{- end }}
{{- if and .Values.enabled (not .Values.writer) }}
---
apiVersion: v1
kind: Pod
metadata:
  name: {{ .Release.Name }}-transfer
  labels: {app: {{ .Release.Name }}-transfer}
spec:
  automountServiceAccountToken: false
  enableServiceLinks: false
  restartPolicy: Never
  securityContext:
    runAsNonRoot: true
    runAsUser: 1000
    runAsGroup: 1000
    fsGroup: 1000
    seccompProfile: {type: RuntimeDefault}
  containers:
    - name: transfer
      image: docker.io/library/python@sha256:1881c05f01b230414fa4b1fc23f0ac4890a34d1ebdfddbf8e06324dc0bf02ff3
      command: [python, "-B", "-c", "import time; time.sleep(86400)"]
      resources:
        requests: {cpu: 10m, memory: 32Mi}
        limits: {cpu: 250m, memory: 96Mi}
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities: {drop: ["ALL"]}
      volumeMounts: [{name: history, mountPath: /history}]
  volumes:
    - name: history
      persistentVolumeClaim: {claimName: {{ (printf "%s-history" .Release.Name) | quote }}}
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: {{ .Release.Name }}-transfer
spec:
  podSelector: {matchLabels: {app: {{ .Release.Name }}-transfer}}
  policyTypes: [Ingress, Egress]
  ingress: []
  egress: []
{{- end }}
