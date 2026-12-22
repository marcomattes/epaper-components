# Security policy

## Supported versions

Security fixes go into the current major version, 2.x, and are released as a
patch. Older majors do not receive fixes.

## Reporting a vulnerability

Report it privately through GitHub: open the **Security** tab of this repository
and choose **Report a vulnerability**. Please do not open a public issue.

Include the component, the package version, and the markup or script that shows
the problem. This project has a single maintainer, so there is no guaranteed
response time.

## What counts

The library renders attribute values and JSON data into the light DOM. A value
that reaches the page as markup, or a URL attribute that executes script, is a
vulnerability. Child markup written by the page itself is not: components keep it
as it is, so untrusted HTML has to be sanitized before it is placed inside an
element.
