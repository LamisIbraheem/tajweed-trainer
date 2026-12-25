#!/usr/bin/perl
# Builds the lesson pages for search engines: lessons/…, ar/lessons/…, sitemap.xml and robots.txt, from js/data.js
# (the page template is in tools/build_lessons.html; Edge runs it without a window).
# Run after every change to js/data.js, js/audio.js, js/i18n.js or the ?v= in index.html:   perl tools/build_lessons.pl
use strict; use warnings; use JSON::PP; use MIME::Base64; use File::Path 'make_path'; use File::Basename; use Cwd 'getcwd'; use File::Temp 'tempdir';
-f "js/data.js" or die "run this from the project folder\n";
my $site = "https://tajweed.muallim.dev";
open my $i, '<', 'index.html' or die $!; my ($v) = join('', <$i>) =~ /style\.css\?v=(\w+)/ or die "no version"; close $i;
my ($edge) = grep { -x } map { "$_/Microsoft/Edge/Application/msedge.exe" } "C:/Program Files (x86)", "C:/Program Files"; $edge or die "Edge not found\n";
chomp(my $dir = `cygpath -m "@{[getcwd]}"`); $dir =~ s/ /%20/g;
chomp(my $tmp = `cygpath -m "@{[tempdir(CLEANUP => 1)]}"`);
open my $p, '-|', $edge, '--headless=new', '--disable-gpu', '--no-first-run', "--user-data-dir=$tmp", '--allow-file-access-from-files', '--dump-dom', "file:///$dir/tools/build_lessons.html#$v%7C$site" or die $!;
my $dom = join '', <$p>; close $p;
$dom =~ />BEGIN([A-Za-z0-9+\/=]+)END</ or die "the builder page failed (open tools/build_lessons.html in a browser and look at the console)\n";
my $out = decode_json(decode_base64($1));
for my $f (sort keys %$out) { make_path(dirname($f)); open my $o, '>:raw', $f or die "$f: $!"; my $t = $out->{$f}; utf8::encode($t); $t =~ s/[ \t]+$//mg; print $o $t; close $o; }
print scalar(keys %$out), " files written (version $v)\n";
