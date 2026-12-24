// Answer lists. Format per entry: name[=alias=alias]
// Entries are grouped by how commonly players are likely to say them:
// group 0 is the most common (10 points), group 4 the rarest (100 points).
// `tags` adds the facts that twists filter on: { tag: 'name,name,...' }.
const split = s => s.split(',').map(x => x.trim()).filter(Boolean);
const build = (groups, tags = {}) => {
  const items = groups.flatMap((g, tier) => split(g).map(entry => {
    const [name, ...aliases] = entry.split('=');
    return { name, aliases, tier, tags: [] };
  }));
  const byName = new Map(items.map(i => [i.name.toLowerCase(), i]));
  for (const [tag, names] of Object.entries(tags)) {
    for (const n of split(names)) {
      const item = byName.get(n.toLowerCase());
      if (!item) throw new Error(`tag ${tag}: unknown entry ${n}`);
      item.tags.push(tag);
    }
  }
  return items;
};

export const lists = {
  languages: build([
    'Python,JavaScript=js,Java,C,C++=cpp,C#=csharp=c sharp,HTML,CSS',
    'TypeScript=ts,PHP,Ruby,Go=golang,Swift,Kotlin,SQL,Rust,R',
    'Scala,Perl,Dart,Haskell,Lua,MATLAB,Assembly=asm,Bash=shell,Objective-C=objective c,Scratch,Visual Basic=vb',
    'Julia,Elixir,Clojure,F#=fsharp,Erlang,Fortran,COBOL,Lisp,Groovy,PowerShell,Solidity,OCaml,Prolog,Pascal,Ada,Scheme,Zig',
    'Nim,Crystal,Elm,Racket,Forth,APL,Smalltalk,Tcl,D,V,Haxe,PureScript,ReScript,Idris,Agda,Coq,Lean,Raku,Delphi,ABAP,VHDL,Verilog,Mojo,Gleam,Odin,Hack,ActionScript,CoffeeScript,AWK,Brainfuck,WebAssembly=wasm,Apex,Simula,ALGOL,PL/I,Logo,Vala,Chapel,Pony,Roc,Unison,Ballerina,Awk2=nawk',
  ], {
    web: 'JavaScript,TypeScript,HTML,CSS,PHP,Ruby,Python,Java,C#,Go,Elixir,Elm,Dart,PureScript,ReScript,WebAssembly,CoffeeScript,ActionScript,Hack,Perl,Scala,Kotlin,Clojure,Rust,Haxe,Gleam',
    clever: 'Brainfuck,Scratch,Logo',
    functional: 'Haskell,Elixir,Clojure,F#,Erlang,Lisp,OCaml,Scheme,Scala,Elm,Racket,PureScript,ReScript,Idris,Agda,Gleam,Roc,Unison',
  }),
  gitCommands: build([
    'add,commit,push,pull,clone,status,init',
    'branch,checkout,merge,log,diff,fetch',
    'rebase,reset,stash,remote,switch,tag,rm,config,show',
    'revert,restore,cherry-pick=cherry pick,mv,clean,blame,reflog,bisect',
    'worktree,submodule,describe,shortlog,grep,apply,am,format-patch,archive,gc,fsck,prune,notes,ls-files,ls-tree,cat-file,rev-parse,rev-list,merge-base,update-index,hash-object,write-tree,commit-tree,filter-branch,range-diff,sparse-checkout,maintenance,bundle,rerere,mergetool,difftool,instaweb,whatchanged,count-objects,verify-pack,pack-refs,symbolic-ref,for-each-ref,name-rev,show-ref,request-pull,send-email,daemon',
  ], { clever: 'blame' }),
  linuxCommands: build([
    'ls,cd,pwd,mkdir,rm,cp,mv,cat,echo,sudo',
    'grep,touch,chmod,man,clear,nano,vim,ssh,find,curl,wget,ps,kill,top',
    'chown,tar,head,tail,less,sed,awk,df,du,ping,zip,unzip,apt,history,which,whoami,rmdir,htop,diff,sort,wc',
    'xargs,uniq,cut,tee,ln,mount,umount,uname,scp,rsync,netstat,ifconfig,ip,systemctl,journalctl,crontab,alias,export,env,date,passwd,useradd,pkill,jobs,bg,fg,nohup,file,stat,more,free,uptime,dig,make,gzip,yum,dnf,pacman',
    'lsof,strace,ltrace,tcpdump,nc,ss,nslookup,traceroute,hostname,dd,fdisk,parted,mkfs,fsck,lsblk,blkid,dmesg,vmstat,iostat,sar,nice,renice,watch,tr,rev,tac,nl,od,xxd,hexdump,split,csplit,paste,join,comm,fold,fmt,column,seq,shuf,yes,printf,basename,dirname,realpath,readlink,mktemp,md5sum,sha256sum,base64,chroot,chattr,lsattr,setfacl,getfacl,usermod,groupadd,id,who,w,last,su,screen,tmux,at,batch,sleep,time,timeout,killall,pgrep,pstree,lscpu,lsusb,lspci,modprobe,lsmod,shutdown,reboot,locate,updatedb,whereis,type,source,bc,cal,factor,shred,sync,truncate,install,patch,cmp,sdiff,iconv,expr,test,tree,jq',
  ], { clever: 'rm,yes' }),
  companies: build([
    'Google=alphabet,Apple,Microsoft,Amazon,Meta=facebook',
    'Netflix,Tesla,Nvidia,Intel,IBM,Samsung,OpenAI,Twitter=x,Adobe,Oracle,Sony,AMD,Uber',
    'Spotify,Salesforce,Dell,HP=hewlett packard,Lenovo,Cisco,PayPal,Airbnb,LinkedIn,GitHub,Anthropic,Zoom,Slack,TikTok=bytedance,Snap=snapchat,Reddit,Qualcomm,Asus,Acer,Huawei,Xiaomi,Nintendo,Valve',
    'Stripe,Shopify,Atlassian,Dropbox,SpaceX,Palantir,Snowflake,Databricks,VMware,Broadcom,Arm,TSMC,Micron,LG,Panasonic,Toshiba,SAP,Twilio,Square=block,Pinterest,Lyft,DoorDash,eBay,Alibaba,Tencent,Baidu,Figma,Canva,Notion,Discord,Docker,GitLab,MongoDB,Cloudflare,Red Hat,Motorola,Nokia,Logitech,Razer,Corsair,MSI,Gigabyte,Western Digital,Seagate',
    'Datadog,HashiCorp,Elastic,Confluent,Okta,CrowdStrike,Fastly,Akamai,Netlify,Vercel,Heroku,DigitalOcean,Linode,Supabase,JetBrains,Canonical,SUSE,Unity,Epic Games,Roblox,Coinbase,Robinhood,Plaid,Ramp,Brex,Rippling,Airtable,Asana,Zapier,HubSpot,Workday,ServiceNow,Zendesk,MediaTek,Marvell,Texas Instruments,NXP,STMicroelectronics,Analog Devices,ASML,Supermicro,Juniper,Arista,NetApp,Pure Storage,Framework,System76,Raspberry Pi,Arduino,Cerebras,Groq,Mistral,Cohere,Hugging Face,Replit,Sourcegraph,Postman,Sentry,PagerDuty,New Relic,Splunk,Grafana Labs,Redis,Neo4j,Cockroach Labs,PlanetScale,Neon,Fly.io,Render,Railway,Temporal,Kong',
  ], {
    hardware: 'Apple,Nvidia,Intel,IBM,Samsung,Sony,AMD,Dell,HP,Lenovo,Cisco,Qualcomm,Asus,Acer,Huawei,Xiaomi,Nintendo,Valve,Google,Microsoft,Amazon,Meta,Tesla,Broadcom,Arm,TSMC,Micron,LG,Panasonic,Toshiba,Motorola,Nokia,Logitech,Razer,Corsair,MSI,Gigabyte,Western Digital,Seagate,MediaTek,Marvell,Texas Instruments,NXP,STMicroelectronics,Analog Devices,ASML,Supermicro,Juniper,Arista,NetApp,Pure Storage,Framework,System76,Raspberry Pi,Arduino,Cerebras,Groq',
    cloud: 'Google,Microsoft,Amazon,Oracle,IBM,Alibaba,Tencent,Cloudflare,DigitalOcean,Linode,Heroku,Vercel,Netlify,Supabase,Fly.io,Render,Railway,Snowflake,Databricks,Salesforce',
  }),
  extensions: build([
    'jpg=jpeg,png,pdf,txt,html,mp3,mp4',
    'gif,js,css,py,zip,exe,doc,docx,java,json,csv,xlsx',
    'svg,c,cpp,h,md,xml,ts,wav,avi,mov,pptx,xls,ppt,rar,sql,php,sh,jar,class',
    'webp,bmp,tiff=tif,ico,heic,psd,mkv,webm,flac,aac,ogg,yaml,yml,toml,ini,log,rs,go,rb,swift,kt,cs,jsx,tsx,vue,scss,bat,dll,so,apk,dmg,iso,tar,gz,7z,env,lock,ipynb,m4a,flv,wmv',
    'avif,raw,cr2,nef,dng,tga,pcx,ppm,pgm,xcf,ai,eps,indd,mid=midi,aiff,opus,wma,m4v,3gp,mpg,vob,srt,vtt,epub,mobi,odt,ods,odp,rtf,tex,bib,rst,adoc,tsv,parquet,avro,proto,wasm,pyc,pyd,whl,deb,rpm,msi,appimage,xz,bz2,zst,pem,crt,key,pub,p12,pfx,asm,s,o,a,lib,hs,ex,exs,erl,clj,scala,ml,fs,lua,pl,r,jl,zig,nim,dart,m,mm,ps1,cfg,conf,properties,gradle,pom,cmake,mk,diff,patch,bak,tmp,swp,dat,bin,hex,img,vmdk,ova,torrent,ics,vcf,kml,gpx,stl,obj,fbx,glb,gltf,blend',
  ], {
    image: 'jpg,png,gif,svg,webp,bmp,tiff,ico,heic,psd,avif,raw,cr2,nef,dng,tga,pcx,ppm,pgm,xcf,ai,eps',
    audio: 'mp3,wav,flac,aac,ogg,m4a,mid,aiff,opus,wma',
    video: 'mp4,avi,mov,mkv,webm,flv,wmv,m4v,3gp,mpg,vob',
    archive: 'zip,rar,jar,tar,gz,7z,xz,bz2,zst,apk,dmg,iso,deb,rpm,whl',
    code: 'js,py,java,c,cpp,h,ts,sql,php,sh,rs,go,rb,swift,kt,cs,jsx,tsx,vue,scss,css,html,hs,ex,exs,erl,clj,scala,ml,fs,lua,pl,r,jl,zig,nim,dart,m,mm,ps1,asm',
  }),
  httpCodes: build([
    '404,200,500',
    '403,400,401,301,302,201',
    '204,502,503,418,304,429',
    '405,408,409,307,308,504,501,202,100,101',
    '102,103,203,205,206,207,208,226,300,303,305,402,406,407,410,411,412,413,414,415,416,417,421,422,423,424,425,426,428,431,451,505,506,507,508,510,511',
  ], {
    '1xx': '100,101,102,103',
    '2xx': '200,201,202,203,204,205,206,207,208,226',
    '3xx': '300,301,302,303,304,305,307,308',
    '4xx': '400,401,402,403,404,405,406,407,408,409,410,411,412,413,414,415,416,417,418,421,422,423,424,425,426,428,429,431,451',
    '5xx': '500,501,502,503,504,505,506,507,508,510,511',
  }),
  databases: build([
    'MySQL,PostgreSQL=postgres,MongoDB=mongo,SQLite',
    'Redis,Oracle,SQL Server=mssql,Firebase,MariaDB',
    'DynamoDB,Cassandra,Elasticsearch,Supabase,Snowflake,Neo4j,BigQuery,Access=microsoft access,Firestore',
    'CouchDB,Redshift,InfluxDB,CockroachDB,ClickHouse,DuckDB,Db2,HBase,Memcached,Couchbase,PlanetScale,Neon,Aurora,Cosmos DB=cosmosdb,Pinecone,TimescaleDB,Realm,Teradata',
    'ArangoDB,OrientDB,RavenDB,RethinkDB,ScyllaDB,FoundationDB,LevelDB,RocksDB,Berkeley DB=berkeleydb,Firebird,H2,HSQLDB,Derby,Informix,Sybase,Ingres,Vertica,Greenplum,SingleStore,VoltDB,NuoDB,TiDB,YugabyteDB,Vitess,Citus,QuestDB,VictoriaMetrics,Prometheus,Druid,Pinot,Trino,Hive,Weaviate,Qdrant,Milvus,Chroma,Dgraph,JanusGraph,TigerGraph,Memgraph,SurrealDB,EdgeDB,FaunaDB=fauna,Riak,Aerospike,Hazelcast,Ignite,etcd,ZooKeeper,Valkey,KeyDB,Dragonfly,LMDB,Kuzu,Turso,MotherDuck,MarkLogic,IMS,Adabas,dBase,FoxPro,Paradox,FileMaker,ObjectBox,PouchDB,Datomic,XTDB,TerminusDB,Meilisearch,Typesense,OpenSearch,Solr',
  ], {
    relational: 'MySQL,PostgreSQL,SQLite,Oracle,SQL Server,MariaDB,Supabase,Access,CockroachDB,Db2,PlanetScale,Neon,Aurora,Firebird,H2,HSQLDB,Derby,Informix,Sybase,Ingres,SingleStore,VoltDB,NuoDB,TiDB,YugabyteDB,Turso',
    nosql: 'MongoDB,Redis,Firebase,DynamoDB,Cassandra,Elasticsearch,Neo4j,Firestore,CouchDB,HBase,Memcached,Couchbase,Cosmos DB,Realm,ArangoDB,OrientDB,RavenDB,RethinkDB,ScyllaDB,LevelDB,RocksDB,Riak,Aerospike,etcd,Valkey,Dragonfly,JanusGraph,Dgraph,PouchDB,SurrealDB',
  }),
  algorithms: build([
    'bubble sort,binary search,merge sort,quicksort=quick sort',
    'insertion sort,selection sort,linear search,Dijkstra=dijkstras,breadth-first search=bfs,depth-first search=dfs',
    'heap sort=heapsort,A*=a star,radix sort,counting sort,bucket sort,dynamic programming,two pointers,sliding window,Huffman coding=huffman,RSA,SHA-256=sha256,Euclidean=euclid,PageRank',
    'Kruskal,Prim,Bellman-Ford=bellman ford,Floyd-Warshall=floyd warshall,topological sort,KMP=knuth morris pratt,Kadane,Sieve of Eratosthenes=sieve,shell sort,Timsort=tim sort,union find,backtracking,minimax,k-means=kmeans,gradient descent,backpropagation=backprop,AES,MD5,Fisher-Yates=fisher yates,LZW,Tarjan,Floyd cycle detection=tortoise and hare',
    'Rabin-Karp=rabin karp,Boyer-Moore=boyer moore,Aho-Corasick=aho corasick,Z algorithm,Manacher,Ford-Fulkerson=ford fulkerson,Edmonds-Karp,Dinic,Kosaraju,Johnson,Boruvka,Graham scan,Jarvis march,quickselect,interpolation search,exponential search,jump search,ternary search,cocktail sort,comb sort,gnome sort,cycle sort,pancake sort,bogosort=bogo sort,sleep sort,stooge sort,introsort,tree sort,pigeonhole sort,Paxos,Raft,Bloom filter,Miller-Rabin,Pollard rho,Karatsuba,Strassen,FFT=fast fourier transform,Newton method=newtons method,simulated annealing,genetic algorithm,alpha-beta pruning,Monte Carlo tree search=mcts,Viterbi,Needleman-Wunsch,Smith-Waterman,Levenshtein,Luhn,consistent hashing,reservoir sampling,Bresenham,flood fill,marching cubes,Christofides,Hungarian,Hopcroft-Karp,Lamport,Diffie-Hellman,Morris traversal,Booth,Shor,Grover,Bentley-Ottmann,ant colony,expectation maximization,apriori,random forest,XGBoost,DBSCAN,IDA*,jump point search,Yen,SPFA,Kahn,Mo algorithm,Hamming,Reed-Solomon,Deflate,LZ77,Burrows-Wheeler',
  ], {
    sorting: 'bubble sort,merge sort,quicksort,insertion sort,selection sort,heap sort,radix sort,counting sort,bucket sort,shell sort,Timsort,cocktail sort,comb sort,gnome sort,cycle sort,pancake sort,bogosort,sleep sort,stooge sort,introsort,tree sort,pigeonhole sort,topological sort',
    graph: 'Dijkstra,breadth-first search,depth-first search,A*,PageRank,Kruskal,Prim,Bellman-Ford,Floyd-Warshall,topological sort,Tarjan,Ford-Fulkerson,Edmonds-Karp,Dinic,Kosaraju,Johnson,Boruvka,Hopcroft-Karp,IDA*,jump point search,Yen,SPFA,Kahn',
    searching: 'binary search,linear search,breadth-first search,depth-first search,A*,interpolation search,exponential search,jump search,ternary search,quickselect,IDA*,jump point search',
  }),
  frameworks: build([
    'React,Angular,Django,Flask,Spring=spring boot',
    'Vue=vuejs=vue.js,Express=expressjs,Next.js=nextjs=next,Bootstrap,Ruby on Rails=rails,.NET=dotnet,Node.js=node=nodejs,Flutter,React Native,Laravel',
    'Svelte,FastAPI,TensorFlow,PyTorch,Tailwind=tailwind css=tailwindcss,ASP.NET,jQuery,Electron,Unity,Nuxt,NestJS=nest,SwiftUI',
    'Gatsby,Remix,Astro,Ember,Solid=solidjs,Symfony,Ionic,Xamarin,Phoenix,Gin,Koa,Fastify,Hibernate,Keras,Pandas,Qt,Expo,SvelteKit,Jetpack Compose,CodeIgniter,Tornado,Vite',
    'Qwik,Preact,Alpine.js=alpine,Backbone,Meteor,Lit,Stencil,Marko,htmx,Hapi,Sails,Adonis,Hono,Elysia,Fiber,Echo,Beego,Actix,Axum,Rocket,Warp,Micronaut,Quarkus,Ktor,Vert.x,Dropwizard,Play,Grails,Struts,Vaadin,Blazor,MAUI,WPF,Tauri,Capacitor,Cordova,NativeScript,Sinatra,Hanami,CakePHP,Yii,Zend=laminas,Slim,Bottle,Pyramid,Starlette,Litestar,Streamlit,Gradio,Dash,Scrapy,Celery,JUnit,pytest,Jest,Mocha,Cypress,Playwright,Selenium,Kivy,SwiftNIO,Vapor,Servant,Yesod,Ring,Hugo,Jekyll,Eleventy,Docusaurus,Bulma,Foundation,Material UI=mui,Chakra,Three.js=threejs,Phaser,Godot,Unreal=unreal engine,Bevy,LangChain,JAX,scikit-learn=sklearn',
  ], {
    javascript: 'React,Angular,Vue,Express,Next.js,Node.js,React Native,Svelte,jQuery,Electron,Nuxt,NestJS,Gatsby,Remix,Astro,Ember,Solid,Koa,Fastify,Expo,SvelteKit,Vite,Qwik,Preact,Alpine.js,Backbone,Meteor,Lit,Stencil,Marko,htmx,Hapi,Sails,Adonis,Hono,Elysia,Jest,Mocha,Cypress,Playwright,Three.js,Phaser,Docusaurus,Eleventy',
    python: 'Django,Flask,FastAPI,TensorFlow,PyTorch,Keras,Pandas,Tornado,Bottle,Pyramid,Starlette,Litestar,Streamlit,Gradio,Dash,Scrapy,Celery,pytest,Kivy,LangChain,JAX,scikit-learn',
    web: 'React,Angular,Django,Flask,Spring,Vue,Express,Next.js,Bootstrap,Ruby on Rails,Laravel,Svelte,FastAPI,Tailwind,ASP.NET,jQuery,Nuxt,NestJS,Gatsby,Remix,Astro,Ember,Solid,Symfony,Phoenix,Gin,Koa,Fastify,SvelteKit,CodeIgniter,Tornado,Qwik,Preact,htmx,Hapi,Actix,Axum,Rocket,Sinatra,Yii,Slim,Blazor,Hono,Bulma',
    mobile: 'React Native,Flutter,SwiftUI,Ionic,Xamarin,Expo,Jetpack Compose,MAUI,Capacitor,Cordova,NativeScript,Unity,Kivy,Qt,Tauri',
  }),
  editors: build([
    'VS Code=vscode=visual studio code,Visual Studio,IntelliJ=intellij idea,Vim,PyCharm',
    'Eclipse,Sublime Text=sublime,Notepad++,Xcode,Android Studio,Nano,Emacs,Notepad,Cursor',
    'Atom,NetBeans,WebStorm,Neovim=nvim,CLion,Jupyter,Replit,Code::Blocks=codeblocks,Dev-C++=devc++,RStudio',
    'Rider,GoLand,PhpStorm,RubyMine,DataGrip,RustRover,Zed,Windsurf,Brackets,TextMate,BBEdit,gedit,Kate,Spyder,IDLE,Thonny,BlueJ,DrRacket,CodeSandbox,StackBlitz,Codespaces,Colab,MATLAB',
    'Helix,Kakoune,Micro,Lapce,Geany,KDevelop,Qt Creator,MonoDevelop,JDeveloper,greenfoot,Aptana,Komodo,UltraEdit,EditPlus,TextPad,Coda,Nova,Lite XL,Pulsar,VSCodium,Theia,Eclipse Che,Gitpod,AWS Cloud9=cloud9,Glitch,CodePen,JSFiddle,Wing,Eric,Anjuta,SlickEdit,Acme,ed,ex,joe,mg,Arduino IDE,PlatformIO,Keil,IAR,STM32CubeIDE,MPLAB,Delphi,Lazarus,FlashDevelop,SharpDevelop,AppCode,Fleet,Trae,Kiro,Antigravity,Void',
  ], {
    clever: 'Notepad,Emacs,ed',
    terminal: 'Vim,Nano,Emacs,Neovim,Helix,Kakoune,Micro,ed,ex,joe,mg',
  }),
  cloud: build([
    'S3,EC2,Lambda',
    'Azure Functions,Firebase,RDS,DynamoDB,Google Drive,CloudFront,Azure',
    'IAM,VPC,SQS,SNS,Route 53=route53,EKS,ECS,Cloud Run,BigQuery,Cloud Functions,App Engine,Compute Engine,Cloud Storage,Blob Storage,Cosmos DB=cosmosdb,Vercel,Netlify,Heroku',
    'CloudWatch,CloudFormation,API Gateway,Fargate,Elastic Beanstalk,Amplify,Cognito,SageMaker,Redshift,Aurora,ElastiCache,EBS,EFS,AKS,GKE,Azure DevOps,Cloud SQL,Firestore,Pub/Sub=pubsub,Workers=cloudflare workers,R2,App Service,Active Directory=entra id,Supabase',
    'Kinesis,Step Functions,EventBridge,Athena,Glue,EMR,Lightsail,Glacier,Secrets Manager,KMS,CloudTrail,WAF,Shield,GuardDuty,CodeBuild,CodeDeploy,CodePipeline,AppSync,Neptune,DocumentDB,Timestream,OpenSearch,MSK,Batch,Outposts,Snowball,Direct Connect,Transit Gateway,Global Accelerator,Textract,Rekognition,Polly,Comprehend,Bedrock,Lex,Transcribe,Translate,QuickSight,Spanner,Bigtable,Dataflow,Dataproc,Vertex AI,Cloud Armor,Cloud CDN,Cloud Build,Artifact Registry,Memorystore,Looker,Service Bus,Event Grid,Event Hubs,Key Vault,Logic Apps,Synapse,Data Factory,Container Apps,Front Door,Durable Objects,D1,Pages,Droplets,Spaces',
  ], {
    aws: 'S3,EC2,Lambda,RDS,DynamoDB,CloudFront,IAM,VPC,SQS,SNS,Route 53,EKS,ECS,CloudWatch,CloudFormation,API Gateway,Fargate,Elastic Beanstalk,Amplify,Cognito,SageMaker,Redshift,Aurora,ElastiCache,EBS,EFS,Kinesis,Step Functions,EventBridge,Athena,Glue,EMR,Lightsail,Glacier,Secrets Manager,KMS,CloudTrail,WAF,Shield,GuardDuty,CodeBuild,CodeDeploy,CodePipeline,AppSync,Neptune,DocumentDB,Timestream,OpenSearch,MSK,Batch,Outposts,Snowball,Direct Connect,Transit Gateway,Global Accelerator,Textract,Rekognition,Polly,Comprehend,Bedrock,Lex,Transcribe,Translate,QuickSight',
    google: 'Firebase,Google Drive,Cloud Run,BigQuery,Cloud Functions,App Engine,Compute Engine,Cloud Storage,GKE,Cloud SQL,Firestore,Pub/Sub,Spanner,Bigtable,Dataflow,Dataproc,Vertex AI,Cloud Armor,Cloud CDN,Cloud Build,Artifact Registry,Memorystore,Looker',
    storage: 'S3,DynamoDB,Google Drive,RDS,Cloud Storage,Blob Storage,Cosmos DB,BigQuery,Redshift,Aurora,ElastiCache,EBS,EFS,Glacier,Cloud SQL,Firestore,R2,DocumentDB,Neptune,Timestream,Spanner,Bigtable,Memorystore,D1,Spaces',
  }),
  protocols: build([
    'HTTP,HTTPS,TCP,IP,FTP',
    'UDP,SSH,SMTP,DNS,WiFi=wi-fi,Bluetooth,TLS,SSL',
    'DHCP,POP3=pop,IMAP,Telnet,WebSocket=websockets,SFTP,ICMP,ARP,OAuth,Ethernet',
    'NTP,SNMP,LDAP,RDP,SIP,RTP,MQTT,QUIC,gRPC,WebRTC,IPsec,BGP,OSPF,NAT,VPN,SMB,NFS,SOAP,HTTP/2=http2,HTTP/3=http3,SAML,OpenID Connect=oidc,NFC,USB',
    'RIP,EIGRP,IS-IS,STP,PPP,HDLC,IGMP,SCTP,DCCP,RTSP,RTMP,AMQP,STOMP,XMPP,IRC,NNTP,TFTP,FTPS,SCP,Kerberos,RADIUS,DNSSEC,DNS over HTTPS=doh,mDNS,UPnP,Zigbee,Z-Wave,LoRaWAN,CoAP,Modbus,CAN,I2C,SPI,UART,MPLS,VLAN,VXLAN,GRE,L2TP,PPTP,WireGuard,OpenVPN,SOCKS,WHOIS,Finger,Gopher,Gemini,BitTorrent,IPFS,Matrix,ActivityPub,CalDAV,CardDAV,WebDAV,Syslog,NetFlow,LLDP,CDP,VRRP,HSRP,PIM,MLD,Thrift,GraphQL,JSON-RPC,XML-RPC,SSE,HLS,DASH,SRT,Wake-on-LAN,iSCSI,PTP',
  ], {
    email: 'SMTP,POP3,IMAP',
    security: 'HTTPS,SSH,TLS,SSL,SFTP,OAuth,IPsec,VPN,SAML,OpenID Connect,Kerberos,RADIUS,DNSSEC,DNS over HTTPS,FTPS,SCP,WireGuard,OpenVPN',
  }),
  htmlTags: build([
    'div,p,a,h1,img,body,html,head',
    'span,ul,li,ol,table,br,input,button,title,form,h2',
    'tr,td,th,script,style,link,meta,header,footer,nav,section,label,select,option,textarea,strong,em,b,i,hr,iframe,video',
    'article,aside,main,audio,canvas,svg,thead,tbody,tfoot,caption,figure,figcaption,source,pre,code,blockquote,h3,h4,h5,h6,small,sub,sup,u,s,details,summary,dialog,fieldset,legend,dl,dt,dd,center,font',
    'abbr,address,area,base,bdi,bdo,cite,col,colgroup,data,datalist,del,dfn,embed,hgroup,ins,kbd,map,mark,menu,meter,noscript,object,optgroup,output,picture,progress,q,rp,rt,ruby,samp,search,slot,template,time,track,var,wbr,marquee,blink,frame,frameset,noframes,big,strike,tt,acronym,applet,param',
  ], {
    clever: 'marquee,blink,center,font',
    forms: 'input,button,form,label,select,option,textarea,fieldset,legend,datalist,optgroup,output,progress,meter',
    tables: 'table,tr,td,th,thead,tbody,tfoot,caption,col,colgroup',
    text: 'p,a,h1,span,br,h2,strong,em,b,i,h3,h4,h5,h6,small,sub,sup,u,s,pre,code,blockquote,abbr,cite,del,dfn,ins,kbd,mark,q,samp,var,wbr,big,strike,tt',
  }),
};
